package fr.studyhub.ai;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.notification.Notice;
import fr.studyhub.notification.Notifications;
import fr.studyhub.shared.AiException;
import fr.studyhub.shared.InvalidRequestException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Pose les mêmes questions à plusieurs modèles, l'un après l'autre, et mesure leur vitesse. Ces questions sont écrites
 * dans l'application : un modèle en ligne ne reçoit rien de personnel.
 */
@Service
public class Benchmark {

    record Question(String title, String prompt, String expected, boolean thinking) {
    }

    /** {@code done} et {@code total} comptent les questions, tous modèles confondus. */
    record Progress(String model, int done, int total) {
    }

    /** {@code running} est nul si aucun comparatif n'est en cours, {@code error} si le dernier s'est bien passé. */
    record State(Progress running, String error, List<ModelMeasure> measures) {
    }

    private static final Logger log = LoggerFactory.getLogger(Benchmark.class);

    private final ModelGateway gateway;
    private final ModelCatalog catalog;
    private final CloudStore cloud;
    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final Notifications notifications;
    private final List<Question> questions;

    private volatile Progress progress;
    private volatile StopSignal stop;
    private volatile String error;

    Benchmark(ModelGateway gateway, ModelCatalog catalog, CloudStore cloud, JdbcClient jdbc, JsonMapper json,
            Notifications notifications) throws IOException {
        this.gateway = gateway;
        this.catalog = catalog;
        this.cloud = cloud;
        this.jdbc = jdbc;
        this.json = json;
        this.notifications = notifications;
        try (var in = new ClassPathResource("ai/comparatif.json").getInputStream()) {
            this.questions = json.readValue(in, new TypeReference<>() {
            });
        }
    }

    /** Une question posée pendant le comparatif changerait de modèle et fausserait les mesures. */
    public void requireIdle() {
        if (progress != null) {
            throw new InvalidRequestException(
                    "Un comparatif de modèles est en cours. Attends sa fin, ou arrête-le dans les paramètres.");
        }
    }

    State state(UUID ownerId) {
        List<ModelMeasure> measures = jdbc.sql("""
                select model, measured_at, tokens_per_second, load_ms, memory_bytes, gpu_percent, answers::text as answers
                from ai_model_measure where owner_id = ? order by tokens_per_second desc
                """).param(ownerId).query((row, index) -> new ModelMeasure(row.getString("model"),
                row.getTimestamp("measured_at").toInstant(), row.getDouble("tokens_per_second"),
                row.getLong("load_ms"), row.getObject("memory_bytes", Long.class),
                row.getObject("gpu_percent", Integer.class),
                json.readValue(row.getString("answers"), new TypeReference<>() {
                }))).list();
        return new State(progress, error, measures);
    }

    /** {@code names} : modèles installés. {@code cloudIds} : modèles en ligne, dont l'usage est facturé. */
    synchronized void start(UUID ownerId, Set<String> names, Set<UUID> cloudIds) {
        requireIdle();
        List<LocalModel> models = names.isEmpty() ? List.of()
                : catalog.list().stream().filter(model -> names.contains(model.name())).toList();
        List<CloudModel> online = cloud.models(ownerId).stream().filter(model -> cloudIds.contains(model.id())).toList();
        int total = (models.size() + online.size()) * questions.size();
        if (total == 0) {
            throw new InvalidRequestException("Choisis au moins un modèle.");
        }
        error = null;
        stop = new StopSignal();
        progress = new Progress(models.isEmpty() ? name(online.getFirst()) : models.getFirst().name(), 0, total);
        Thread.startVirtualThread(() -> run(ownerId, models, online, total, stop));
    }

    private static String name(CloudModel model) {
        return model.provider() + ", " + model.name();
    }

    void stop() {
        StopSignal current = stop;
        if (current != null) {
            current.request();
        }
    }

    private void run(UUID ownerId, List<LocalModel> models, List<CloudModel> online, int total, StopSignal stop) {
        try {
            int done = 0;
            for (LocalModel model : models) {
                measure(ownerId, model, done, total, stop);
                done += questions.size();
            }
            for (CloudModel model : online) {
                measure(ownerId, model, done, total, stop);
                done += questions.size();
            }
        } catch (AiException e) {
            log.warn("Comparatif arrêté", e);
            error = e.getMessage();
        } catch (RuntimeException e) {
            log.error("Comparatif interrompu", e);
            error = "Le comparatif s'est arrêté à cause d'une erreur interne.";
        } finally {
            progress = null;
        }
        if (!stop.isRequested()) {
            String problem = error;
            notifications.add(new Notice(ownerId, "BENCHMARK", Notice.Kind.MODELS, problem != null,
                    problem == null ? "Comparatif des modèles fini" : "Le comparatif des modèles n'a pas abouti",
                    problem == null ? "" : problem, "/parametres/modeles", null));
        }
    }

    /** La vitesse compte ici l'attente du réseau et la réflexion : c'est ce que la personne ressent. */
    private void measure(UUID ownerId, CloudModel model, int alreadyDone, int total, StopSignal stop) {
        List<ModelMeasure.Answer> answers = new ArrayList<>();
        long tokens = 0;
        long millis = 0;
        for (Question question : questions) {
            if (stop.isRequested()) {
                return;
            }
            progress = new Progress(name(model), alreadyDone + answers.size(), total);
            StringBuilder text = new StringBuilder();
            AiResult result = gateway.generate(AiRequest.online(ownerId, AiTask.BENCHMARK, model, Set.of(), null,
                    List.of(new AiRequest.Message(true, question.prompt()))), stop, text::append);
            answers.add(answer(question, text, result));
            tokens += result.outputTokens() == null ? 0 : result.outputTokens();
            millis += result.duration().toMillis();
        }
        if (!stop.isRequested()) {
            save(ownerId, new ModelMeasure(name(model), Instant.now(), tokens * 1000.0 / Math.max(1, millis), 0, null, null,
                    answers));
        }
    }

    private static ModelMeasure.Answer answer(Question question, StringBuilder text, AiResult result) {
        return new ModelMeasure.Answer(question.title(), question.prompt(), question.expected(),
                text.toString().strip(), result.duration().toMillis(), result.truncated());
    }

    private void measure(UUID ownerId, LocalModel model, int alreadyDone, int total, StopSignal stop) {
        if (stop.isRequested()) {
            return;
        }
        progress = new Progress(model.name(), alreadyDone, total);
        catalog.unload(model.name());
        // Premier appel à part : il charge le modèle et n'est pas représentatif de la vitesse.
        AiResult warmUp = gateway.generate(request(ownerId, model, "Réponds seulement : prêt.", model.thinks(false)), stop, part -> {
        });
        LocalModel.Loaded loaded = null;
        List<ModelMeasure.Answer> answers = new ArrayList<>();
        long tokens = 0;
        Duration generation = Duration.ZERO;
        for (Question question : questions) {
            StringBuilder text = new StringBuilder();
            AiResult result = gateway.generate(
                    request(ownerId, model, question.prompt(), model.thinks(question.thinking())), stop,
                    text::append);
            if (stop.isRequested()) {
                return;
            }
            answers.add(answer(question, text, result));
            tokens += result.outputTokens() == null ? 0 : result.outputTokens();
            generation = generation.plus(result.generation());
            progress = new Progress(model.name(), alreadyDone + answers.size(), total);
            loaded = catalog.require(model.name()).loaded();
        }
        double speed = generation.isZero() ? 0 : tokens * 1e9 / generation.toNanos();
        save(ownerId, new ModelMeasure(model.name(), Instant.now(), speed, warmUp.load().toMillis(),
                loaded == null ? null : loaded.memoryBytes(), loaded == null ? null : loaded.gpuPercent(), answers));
    }

    private static AiRequest request(UUID ownerId, LocalModel model, String prompt, boolean thinking) {
        return new AiRequest(ownerId, AiTask.BENCHMARK, model.name(), thinking, Set.of(), null,
                List.of(new AiRequest.Message(true, prompt)));
    }

    private void save(UUID ownerId, ModelMeasure measure) {
        jdbc.sql("""
                insert into ai_model_measure (owner_id, model, measured_at, tokens_per_second, load_ms, memory_bytes,
                                              gpu_percent, answers)
                values (:owner, :model, now(), :speed, :load, :memory, :gpu, :answers::jsonb)
                on conflict (owner_id, model) do update
                set measured_at = excluded.measured_at, tokens_per_second = excluded.tokens_per_second,
                    load_ms = excluded.load_ms, memory_bytes = excluded.memory_bytes,
                    gpu_percent = excluded.gpu_percent, answers = excluded.answers
                """)
                .param("owner", ownerId).param("model", measure.model()).param("speed", measure.tokensPerSecond())
                .param("load", measure.loadMs()).param("memory", measure.memoryBytes())
                .param("gpu", measure.gpuPercent()).param("answers", json.writeValueAsString(measure.answers()))
                .update();
    }
}
