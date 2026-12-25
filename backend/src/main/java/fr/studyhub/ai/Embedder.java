package fr.studyhub.ai;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import fr.studyhub.shared.AiException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

/** Transforme un texte en vecteur : deux textes de sens proche ont des vecteurs proches. Toujours sur l'ordinateur. */
@Service
public class Embedder {

    public static final int DIMENSIONS = 1024;

    private record Vectors(List<float[]> embeddings) {
    }

    private final RestClient ollama;
    private final AiProperties properties;

    Embedder(RestClient.Builder builder, @Value("${spring.ai.ollama.base-url}") String baseUrl,
            AiProperties properties) {
        // Le chargement du modèle compte dans le premier appel.
        this.ollama = OllamaHttp.client(builder, baseUrl, Duration.ofMinutes(5));
        this.properties = properties;
    }

    public String model() {
        return properties.embeddingModel();
    }

    /**
     * Un vecteur par texte, dans l'ordre. Bloque : à ne pas appeler dans une transaction. Ollama choisit la carte
     * graphique s'il y a de la place : seize passages y prennent une demi-seconde, contre cinquante sur le processeur.
     */
    public List<float[]> embedPassages(List<String> texts) {
        return embed(texts, Map.of("num_ctx", properties.embeddingContextTokens()));
    }

    /** Sur le processeur : un dixième de seconde, et le modèle qui va répondre reste sur la carte graphique. */
    public float[] embedQuestion(String question) {
        return embed(List.of(question), Map.of("num_gpu", 0, "num_ctx", properties.embeddingContextTokens())).getFirst();
    }

    private List<float[]> embed(List<String> texts, Map<String, Object> options) {
        List<float[]> vectors = OllamaHttp.call(() -> {
            try {
                return ollama.post().uri("/api/embed")
                        .body(Map.of("model", model(), "input", texts, "options", options))
                        .retrieve().body(Vectors.class).embeddings();
            } catch (HttpClientErrorException.NotFound e) {
                throw AiException.searchModelMissing(model());
            }
        });
        if (vectors == null || vectors.size() != texts.size() || vectors.stream().anyMatch(v -> v.length != DIMENSIONS)) {
            throw AiException.failed(new IllegalStateException("Vecteurs inattendus de " + model()));
        }
        return vectors;
    }
}
