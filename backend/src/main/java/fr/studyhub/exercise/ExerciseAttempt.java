package fr.studyhub.exercise;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Un essai.
 *
 * @param review     avis d'un modèle sur la réponse, ou nul
 * @param revealedAt moment où la correction a été affichée, ou nul
 * @param result     jugé par la personne, nul tant que l'essai n'est pas terminé
 */
record ExerciseAttempt(UUID id, String answer, boolean hintSeen, Review review, Instant startedAt, Instant revealedAt,
        ExerciseResult result, Instant finishedAt) {

    record Review(List<String> right, List<String> wrong, String advice) {
    }
}
