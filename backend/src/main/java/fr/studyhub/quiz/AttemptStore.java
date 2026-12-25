package fr.studyhub.quiz;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Source;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.json.JsonMapper;

/** Séries de questions et réponses données. Une réponse corrigée ne se modifie jamais. */
@Repository
@Transactional
class AttemptStore {

    private record Header(UUID courseId, boolean immediate, Instant startedAt, Instant finishedAt) {
    }

    private final JdbcClient jdbc;
    private final JsonMapper json;

    AttemptStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /** Mélange les questions et leurs choix. */
    UUID start(UUID ownerId, UUID courseId, boolean immediate, List<QuizQuestion> questions) {
        UUID id = UUID.randomUUID();
        jdbc.sql("insert into quiz_attempt (id, owner_id, course_id, immediate) values (?, ?, ?, ?)")
                .params(id, ownerId, courseId, immediate).update();
        List<QuizQuestion> shuffled = new ArrayList<>(questions);
        Collections.shuffle(shuffled);
        int number = 0;
        for (QuizQuestion question : shuffled) {
            jdbc.sql("insert into quiz_answer (attempt_id, owner_id, number, question_id, content) values (?, ?, ?, ?, ?::jsonb)")
                    .params(id, ownerId, ++number, question.id(), json.writeValueAsString(AskedQuestion.of(question))).update();
        }
        return id;
    }

    @Transactional(readOnly = true)
    Attempt get(UUID ownerId, UUID id) {
        return read(ownerId, id, "");
    }

    void answer(UUID ownerId, UUID id, int number, List<Integer> chosen) {
        Attempt attempt = open(ownerId, id);
        Attempt.Item item = attempt.items().stream().filter(i -> i.number() == number).findFirst()
                .orElseThrow(() -> new NotFoundException("Cette question n'est pas dans la série."));
        if (item.correct() != null) {
            throw new InvalidRequestException("Tu as déjà répondu à cette question. Recharge la page.");
        }
        List<Integer> sorted = item.content().usable(chosen);
        jdbc.sql("""
                update quiz_answer set chosen = :chosen, correct = :correct, answered_at = clock_timestamp()
                where attempt_id = :id and owner_id = :owner and number = :number
                """).param("chosen", sorted.toArray(Integer[]::new))
                .param("correct", attempt.immediate() ? item.content().solvedBy(sorted) : null, Types.BOOLEAN)
                .param("id", id).param("owner", ownerId).param("number", number).update();
    }

    /** Une question sans réponse compte comme fausse. */
    void finish(UUID ownerId, UUID id) {
        for (Attempt.Item item : open(ownerId, id).items()) {
            if (item.correct() == null) {
                jdbc.sql("""
                        update quiz_answer set correct = ?, answered_at = coalesce(answered_at, clock_timestamp())
                        where attempt_id = ? and owner_id = ? and number = ?
                        """).params(item.content().solvedBy(item.chosen()), id, ownerId, item.number()).update();
            }
        }
        jdbc.sql("update quiz_attempt set finished_at = clock_timestamp() where id = ? and owner_id = ?")
                .params(id, ownerId).update();
    }

    /** Une série terminée reste dans l'historique. */
    void abandon(UUID ownerId, UUID id) {
        open(ownerId, id);
        jdbc.sql("delete from quiz_attempt where id = ? and owner_id = ?").params(id, ownerId).update();
    }

    /** La plus récente d'abord. */
    @Transactional(readOnly = true)
    List<Attempt.Summary> list(UUID ownerId, UUID courseId) {
        return jdbc.sql("""
                select t.id, t.immediate, t.started_at, t.finished_at, count(*)::int as total,
                       count(a.chosen)::int as answered,
                       (count(*) filter (where a.correct and t.finished_at is not null))::int as "right"
                from quiz_attempt t join quiz_answer a on a.attempt_id = t.id
                where t.owner_id = ? and t.course_id = ? group by t.id order by t.started_at desc
                """).params(ownerId, courseId).query((row, index) -> new Attempt.Summary(row.getObject("id", UUID.class),
                        row.getBoolean("immediate"), instant(row, "started_at"), instant(row, "finished_at"),
                        row.getInt("total"), row.getInt("answered"), row.getInt("right"))).list();
    }

    /** Verrouille la série : deux envois simultanés passent l'un après l'autre. */
    private Attempt open(UUID ownerId, UUID id) {
        Attempt attempt = read(ownerId, id, " for update");
        if (attempt.finishedAt() != null) {
            throw new InvalidRequestException("Cette série est déjà terminée. Recharge la page.");
        }
        return attempt;
    }

    private Attempt read(UUID ownerId, UUID id, String lock) {
        Header header = jdbc.sql("select course_id, immediate, started_at, finished_at from quiz_attempt "
                + "where id = ? and owner_id = ?" + lock).params(id, ownerId)
                .query((row, index) -> new Header(row.getObject("course_id", UUID.class), row.getBoolean("immediate"),
                        instant(row, "started_at"), instant(row, "finished_at")))
                .optional().orElseThrow(() -> new NotFoundException("Cette série n'existe pas ou a été abandonnée."));
        List<Attempt.Item> items = jdbc.sql("""
                select a.*, exists (select 1 from document d where d.owner_id = a.owner_id
                                    and d.id = (a.content -> 'source' ->> 'documentId')::uuid) as document_exists
                from quiz_answer a where a.attempt_id = ? and a.owner_id = ? order by a.number
                """).params(id, ownerId).query(this::item).list();
        return new Attempt(id, header.courseId(), header.immediate(), header.startedAt(), header.finishedAt(), items);
    }

    private Attempt.Item item(ResultSet row, int index) throws SQLException {
        var content = json.readValue(row.getString("content"), AskedQuestion.class);
        Source source = content.source();
        if (source != null && !row.getBoolean("document_exists")) {
            content = content.withSource(source.unlinked());
        }
        Array chosen = row.getArray("chosen");
        return new Attempt.Item(row.getInt("number"), row.getObject("question_id", UUID.class), content,
                chosen == null ? null : List.of((Integer[]) chosen.getArray()), row.getObject("correct", Boolean.class));
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        OffsetDateTime time = row.getObject(column, OffsetDateTime.class);
        return time == null ? null : time.toInstant();
    }
}
