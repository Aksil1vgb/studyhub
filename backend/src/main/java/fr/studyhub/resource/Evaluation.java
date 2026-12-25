package fr.studyhub.resource;

import java.time.Instant;
import java.util.UUID;

/**
 * Une réponse évaluée : question de QCM corrigée, ou exercice comparé à sa correction.
 *
 * @param itemId     question ou exercice, nul s'il a été supprimé
 * @param title      énoncé de la question ou titre de l'exercice
 * @param score      1 juste, 0,5 en partie, 0 faux
 * @param passedExam donnée pendant un examen dont la note atteint la moyenne
 */
public record Evaluation(UUID courseId, UUID itemId, Skill skill, String title, double score, boolean passedExam, Instant at) {
}
