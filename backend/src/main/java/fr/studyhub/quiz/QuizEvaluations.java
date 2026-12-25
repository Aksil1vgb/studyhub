package fr.studyhub.quiz;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Evaluation;
import fr.studyhub.resource.EvaluationSource;
import fr.studyhub.resource.Skill;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class QuizEvaluations implements EvaluationSource {

    private final JdbcClient jdbc;

    QuizEvaluations(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<Evaluation> evaluations(UUID ownerId, UUID courseId) {
        return jdbc.sql("""
                select t.course_id, a.question_id, a.content ->> 'level' as level, a.content ->> 'statement' as statement,
                       a.correct, a.answered_at
                from quiz_answer a join quiz_attempt t on t.id = a.attempt_id
                where a.owner_id = :owner and a.correct is not null and (:course::uuid is null or t.course_id = :course)
                """).param("owner", ownerId).param("course", courseId).query((row, index) -> new Evaluation(row.getObject("course_id", UUID.class),
                        row.getObject("question_id", UUID.class), Skill.valueOf(row.getString("level")),
                        row.getString("statement"), row.getBoolean("correct") ? 1 : 0, false,
                        row.getObject("answered_at", OffsetDateTime.class).toInstant())).list();
    }
}
