package fr.studyhub.ai;

import java.time.Duration;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.fasterxml.jackson.annotation.JsonProperty;

import fr.studyhub.shared.AiException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

/** Modèles de conversation installés sur l'ordinateur. Les modèles « cloud » d'Ollama sont ignorés. */
@Service
public class ModelCatalog {

    private record Version(String version) {
    }

    private record Details(@JsonProperty("parameter_size") String parameters,
            @JsonProperty("quantization_level") String quantization) {
    }

    private record Tag(String name, long size, String digest, Details details,
            @JsonProperty("remote_host") String remoteHost) {
    }

    private record Tags(List<Tag> models) {
    }

    private record Running(String name, long size, @JsonProperty("size_vram") long sizeVram,
            @JsonProperty("context_length") Integer contextLength) {
    }

    private record RunningList(List<Running> models) {
    }

    private record Show(List<String> capabilities) {
    }

    private final RestClient ollama;
    private final JdbcClient jdbc;
    private final AiProperties properties;

    /** Par empreinte du modèle : ses capacités ne changent pas tant que le modèle est le même. */
    private final Map<String, List<String>> capabilities = new ConcurrentHashMap<>();

    ModelCatalog(RestClient.Builder builder, @Value("${spring.ai.ollama.base-url}") String baseUrl, JdbcClient jdbc,
            AiProperties properties) {
        this.ollama = OllamaHttp.client(builder, baseUrl, Duration.ofSeconds(10));
        this.jdbc = jdbc;
        this.properties = properties;
    }

    String version() {
        return get("/api/version", Version.class).version();
    }

    /** Du plus petit au plus grand. */
    public List<LocalModel> list() {
        Map<String, Running> running = get("/api/ps", RunningList.class).models().stream()
                .collect(Collectors.toMap(Running::name, Function.identity(), (a, b) -> a));
        return get("/api/tags", Tags.class).models().stream()
                .filter(ModelCatalog::isLocal)
                .filter(tag -> capabilities(tag).contains("completion"))
                .map(tag -> new LocalModel(tag.name(), tag.size(),
                        tag.details() == null ? null : tag.details().parameters(),
                        tag.details() == null ? null : tag.details().quantization(),
                        capabilities(tag).contains("thinking"), isAlwaysThinking(tag), loaded(running.get(tag.name()))))
                .sorted(Comparator.comparingLong(LocalModel::sizeBytes).thenComparing(LocalModel::name))
                .toList();
    }

    /** Refuse tout nom qui n'est pas celui d'un modèle installé, y compris un modèle « cloud ». */
    public LocalModel require(String name) {
        return list().stream().filter(model -> model.name().equals(name)).findFirst()
                .orElseThrow(() -> AiException.missing(name));
    }

    /** Modèle choisi dans les paramètres, sinon celui conseillé, sinon le plus petit installé. */
    Optional<String> defaultModel(UUID ownerId, List<LocalModel> models) {
        List<String> names = models.stream().map(LocalModel::name).toList();
        return jdbc.sql("select default_model from ai_settings where owner_id = ?").param(ownerId)
                .query(String.class).optional().filter(names::contains)
                .or(() -> Optional.of(properties.preferredModel()).filter(names::contains))
                .or(() -> names.stream().findFirst());
    }

    /** Modèle par défaut du compte. Échoue si Ollama est arrêté ou n'a aucun modèle. */
    public LocalModel requireDefault(UUID ownerId) {
        List<LocalModel> models = list();
        String name = defaultModel(ownerId, models).orElseThrow(() -> AiException.missing(null));
        return models.stream().filter(model -> model.name().equals(name)).findFirst().orElseThrow();
    }

    void chooseDefault(UUID ownerId, String name) {
        require(name);
        jdbc.sql("""
                insert into ai_settings (owner_id, default_model) values (?, ?)
                on conflict (owner_id) do update set default_model = excluded.default_model
                """).params(ownerId, name).update();
    }

    /** Libère la mémoire, pour mesurer ensuite un vrai chargement. */
    void unload(String name) {
        OllamaHttp.call(() -> ollama.post().uri("/api/generate").body(Map.of("model", name, "keep_alive", 0))
                .retrieve().toBodilessEntity());
    }

    /** DeepSeek R1 ignore la demande de ne pas réfléchir, ce qu'Ollama n'indique pas (mesuré avec la version 0.40). */
    private static boolean isAlwaysThinking(Tag tag) {
        return tag.name().contains("deepseek-r1");
    }

    private static boolean isLocal(Tag tag) {
        return (tag.remoteHost() == null || tag.remoteHost().isEmpty()) && !tag.name().endsWith("cloud");
    }

    private List<String> capabilities(Tag tag) {
        return capabilities.computeIfAbsent(tag.digest(), digest -> {
            List<String> found = OllamaHttp.call(() -> ollama.post().uri("/api/show").body(Map.of("model", tag.name()))
                    .retrieve().body(Show.class)).capabilities();
            return found == null ? List.of() : found;
        });
    }

    private static LocalModel.Loaded loaded(Running running) {
        return running == null || running.size() == 0 ? null : new LocalModel.Loaded(running.size(),
                (int) Math.round(100.0 * running.sizeVram() / running.size()), running.contextLength());
    }

    private <T> T get(String path, Class<T> type) {
        return OllamaHttp.call(() -> ollama.get().uri(path).retrieve().body(type));
    }
}
