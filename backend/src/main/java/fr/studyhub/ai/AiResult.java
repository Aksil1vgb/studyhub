package fr.studyhub.ai;

import java.time.Duration;

/**
 * @param stopped      arrêtée à la demande de l'utilisateur
 * @param truncated    longueur maximale atteinte
 * @param duration     attente totale, chargement du modèle compris
 * @param load         chargement du modèle en mémoire
 * @param generation   rédaction seule, sans le chargement ni la lecture de la question
 */
public record AiResult(boolean stopped, boolean truncated, Duration duration, Duration load, Duration generation,
        Integer promptTokens, Integer outputTokens) {
}
