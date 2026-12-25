package fr.studyhub.exam;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import fr.studyhub.resource.Evaluation;
import fr.studyhub.resource.EvaluationSource;

import org.springframework.stereotype.Component;

@Component
class ExamEvaluations implements EvaluationSource {

    private final ExamStore store;

    ExamEvaluations(ExamStore store) {
        this.store = store;
    }

    @Override
    public List<Evaluation> evaluations(UUID ownerId, UUID courseId) {
        store.finishOverdue(ownerId);
        Map<UUID, Map<Integer, Instant>> times = store.evaluationTimes(ownerId);
        List<Evaluation> evaluations = new ArrayList<>();
        for (Exam exam : store.list(ownerId)) {
            for (Exam.Item item : exam.items()) {
                Instant at = times.getOrDefault(exam.id(), Map.of()).get(item.number());
                if (at != null && item.courseId() != null && (courseId == null || courseId.equals(item.courseId()))) {
                    evaluations.add(new Evaluation(item.courseId(), item.itemId(), item.skill(),
                            item.question() == null ? item.exercise().title() : item.question().statement(),
                            item.score(), exam.passed(), at));
                }
            }
        }
        return evaluations;
    }
}
