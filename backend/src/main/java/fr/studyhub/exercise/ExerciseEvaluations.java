package fr.studyhub.exercise;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Evaluation;
import fr.studyhub.resource.EvaluationSource;
import fr.studyhub.resource.Skill;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class ExerciseEvaluations implements EvaluationSource {

    private final JdbcClient jdbc;

    ExerciseEvaluations(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<Evaluation> evaluations(UUID ownerId, UUID courseId) {
        return jdbc.sql("""
                select r.course_id, e.id, e.title, a.result, a.finished_at
                from exercise_attempt a join exercise e on e.id = a.exercise_id join learning_resource r on r.id = e.id
                where a.owner_id = :owner and a.result is not null and (:course::uuid is null or r.course_id = :course)
                """).param("owner", ownerId).param("course", courseId).query((row, index) -> new Evaluation(row.getObject("course_id", UUID.class),
                        row.getObject("id", UUID.class), Skill.EXERCISE, row.getString("title"),
                        ExerciseResult.valueOf(row.getString("result")).score(), false,
                        row.getObject("finished_at", OffsetDateTime.class).toInstant())).list();
    }
}
