package fr.studyhub.exercise;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

/**
 * Aides et correction, montrées seulement à la demande.
 *
 * @param origin  qui a rédigé les aides, nul s'il n'y en a pas
 * @param teacher correction de l'enseignant, recopiée d'un document, ou nulle
 */
public record Solution(String method, String solution, String mistakes, Origin origin, Source teacher) {

    static Solution of(Exercise exercise) {
        Exercise.Guide guide = exercise.guide();
        return new Solution(guide.method(), guide.solution(), guide.mistakes(), exercise.guideOrigin(), exercise.correction());
    }

    public Solution withTeacher(Source other) {
        return new Solution(method, solution, mistakes, origin, other);
    }
}
