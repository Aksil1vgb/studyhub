package fr.studyhub.quiz;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Service;

/** Questions pour les autres modules. Celles qui ont été écartées n'en font pas partie. */
@Service
public class QuestionBank {

    public record Drawn(UUID questionId, AskedQuestion question) {
    }

    private final QuizStore store;

    QuestionBank(QuizStore store) {
        this.store = store;
    }

    /** Nombre de questions par cours et par niveau. Un cours sans question est absent. */
    public Map<UUID, Map<Level, Integer>> counts(UUID ownerId) {
        return store.counts(ownerId);
    }

    /** Au plus {@code count} questions d'un cours. Les jamais posées passent en premier, celles de {@code last} en dernier. */
    public List<Drawn> draw(UUID ownerId, UUID courseId, Set<Level> levels, int count, Set<UUID> last) {
        return store.draw(ownerId, courseId, levels, count, last).stream()
                .map(question -> new Drawn(question.id(), AskedQuestion.of(question))).toList();
    }
}
