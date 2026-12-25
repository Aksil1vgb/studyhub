package fr.studyhub.ai;

import java.math.BigDecimal;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Trace de chaque appel, sans le texte envoyé ni la réponse. */
@Component
class AiCallLog {

    private static final Logger log = LoggerFactory.getLogger(AiCallLog.class);

    private final JdbcClient jdbc;

    AiCallLog(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    void record(AiRequest request, String outcome, AiResult result) {
        try {
            jdbc.sql("""
                    insert into ai_call (id, owner_id, task, model, cloud, outcome, course_ids, duration_ms,
                                         prompt_tokens, output_tokens, created_at)
                    values (:id, :owner, :task, :model, false, :outcome, :courses, :duration, :prompt, :output, now())
                    """)
                    .param("id", UUID.randomUUID()).param("owner", request.ownerId())
                    .param("task", request.task().name()).param("model", request.model()).param("outcome", outcome)
                    .param("courses", request.courseIds().toArray(UUID[]::new))
                    .param("duration", result.duration().toMillis())
                    .param("prompt", result.promptTokens()).param("output", result.outputTokens()).update();
        } catch (DataAccessException e) {
            // Une réponse déjà reçue ne doit pas être perdue à cause de sa trace.
            log.warn("Appel au modèle non enregistré", e);
        }
    }

    /**
     * Enregistre un envoi en ligne avant qu'il parte, avec un coût estimé. Une erreur ici empêche l'envoi : rien ne doit
     * quitter l'ordinateur sans trace.
     */
    UUID sending(AiRequest request, BigDecimal estimatedCost) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                insert into ai_call (id, owner_id, task, model, provider, cloud, outcome, course_ids, duration_ms, cost,
                                     cost_estimated, created_at)
                values (:id, :owner, :task, :model, :provider, true, 'FAILED', :courses, 0, :cost, true, now())
                """)
                .param("id", id).param("owner", request.ownerId()).param("task", request.task().name())
                .param("model", request.cloud().name()).param("provider", request.cloud().provider())
                .param("courses", request.courseIds().toArray(UUID[]::new)).param("cost", estimatedCost).update();
        return id;
    }

    void sent(UUID id, String outcome, AiResult result, BigDecimal cost, boolean estimated) {
        try {
            jdbc.sql("""
                    update ai_call set outcome = :outcome, duration_ms = :duration, prompt_tokens = :prompt,
                                       output_tokens = :output, cost = :cost, cost_estimated = :estimated where id = :id
                    """)
                    .param("outcome", outcome).param("duration", result.duration().toMillis())
                    .param("prompt", result.promptTokens()).param("output", result.outputTokens())
                    .param("cost", cost).param("estimated", estimated).param("id", id).update();
        } catch (DataAccessException e) {
            // L'envoi reste au journal, avec son coût estimé.
            log.warn("Fin d'un envoi en ligne non enregistrée", e);
        }
    }
}
