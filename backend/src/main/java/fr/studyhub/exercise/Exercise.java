package fr.studyhub.exercise;

import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

/**
 * @param difficulty nulle tant que personne ne l'a estimée
 * @param correction correction de l'enseignant, recopiée d'un document, ou nulle
 * @param edited     énoncé ou titre modifié à la main : l'extrait de {@code source} garde l'original
 * @param source     passage d'où vient l'énoncé, nulle pour un exercice écrit à la main
 * @param discarded  écarté : plus proposé, et pas récupéré à nouveau
 */
record Exercise(UUID id, UUID courseId, String title, String statement, Difficulty difficulty, List<String> notions,
        Guide guide, Origin guideOrigin, Source correction, Origin origin, boolean edited, Source source, boolean discarded) {

    /** Aides facultatives, vides si elles ne sont pas rédigées. */
    record Guide(String hint, String method, String solution, String mistakes) {

        static final Guide NONE = new Guide("", "", "", "");

        /** Garde ce qui est déjà écrit, et prend le reste dans {@code other}. */
        Guide completedBy(Guide other) {
            return new Guide(first(hint, other.hint), first(method, other.method), first(solution, other.solution),
                    first(mistakes, other.mistakes));
        }

        private static String first(String mine, String other) {
            return mine.isEmpty() ? other : mine;
        }
    }

    /** Vrai s'il y a de quoi comparer sa réponse. */
    boolean corrected() {
        return correction != null || !guide.solution().isEmpty();
    }
}
