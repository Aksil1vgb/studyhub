package fr.studyhub.ai;

/**
 * Modèle de conversation installé dans Ollama.
 *
 * @param parameters   par exemple « 8.2B »
 * @param quantization par exemple « Q4_K_M »
 * @param thinking     sait réfléchir avant de répondre
 * @param alwaysThinking réfléchit même si on lui demande de ne pas le faire
 * @param loaded       nul si le modèle n'est pas en mémoire
 */
public record LocalModel(String name, long sizeBytes, String parameters, String quantization, boolean thinking,
        boolean alwaysThinking, Loaded loaded) {

    /** Réflexion à prévoir : elle demande plus de place pour la réponse. */
    public boolean thinks(boolean wanted) {
        return alwaysThinking || wanted && thinking;
    }

    /** {@code gpuPercent} : part du modèle dans la mémoire de la carte graphique. */
    public record Loaded(long memoryBytes, int gpuPercent, Integer contextTokens) {
    }
}
