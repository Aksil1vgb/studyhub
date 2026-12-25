package fr.studyhub.ai;

import java.time.Instant;
import java.util.List;

/**
 * Mesure d'un modèle sur cet ordinateur.
 *
 * @param tokensPerSecond vitesse de rédaction, sans le chargement
 * @param loadMs          chargement du modèle en mémoire
 * @param memoryBytes     nul si Ollama ne l'a pas indiqué, comme {@code gpuPercent}
 */
record ModelMeasure(String model, Instant measuredAt, double tokensPerSecond, long loadMs, Long memoryBytes,
        Integer gpuPercent, List<Answer> answers) {

    /** La question est gardée avec la réponse, car les questions du comparatif peuvent changer. */
    record Answer(String title, String prompt, String expected, String text, long durationMs, boolean truncated) {
    }
}
