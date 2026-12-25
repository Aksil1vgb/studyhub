package fr.studyhub.exercise;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

import org.springframework.stereotype.Service;

/** Exercices pour les autres modules : seulement ceux qui ont une correction et ne sont pas écartés. */
@Service
public class ExerciseBank {

    /** Énoncé et correction copiés au moment où l'exercice est donné. */
    public record Given(UUID exerciseId, String title, String statement, Difficulty difficulty, Origin origin, boolean edited,
            Source source, Solution solution) {

        public Given withSources(Source statementSource, Source teacher) {
            return new Given(exerciseId, title, statement, difficulty, origin, edited, statementSource, solution.withTeacher(teacher));
        }
    }

    /** {@code difficulty} est nulle si personne ne l'a estimée. */
    public record Count(UUID courseId, Difficulty difficulty, int exercises) {
    }

    private final ExerciseStore store;

    ExerciseBank(ExerciseStore store) {
        this.store = store;
    }

    public List<Count> counts(UUID ownerId) {
        return store.counts(ownerId);
    }

    /** Au plus {@code count} exercices d'un cours, jamais essayés d'abord, ceux de {@code last} en dernier. {@code difficulty} nulle : toutes. */
    public List<Given> draw(UUID ownerId, UUID courseId, Difficulty difficulty, int count,
            Set<UUID> last) {
        return store.draw(ownerId, courseId, difficulty, count, last).stream().map(e -> new Given(e.id(), e.title(),
                e.statement(), e.difficulty(), e.origin(), e.edited(), e.source(), Solution.of(e))).toList();
    }
}
