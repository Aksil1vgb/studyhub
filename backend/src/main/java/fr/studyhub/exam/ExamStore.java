package fr.studyhub.exam;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import fr.studyhub.exercise.ExerciseBank;
import fr.studyhub.quiz.AskedQuestion;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.json.JsonMapper;

/** Examens et réponses. L'énoncé et la correction sont copiés au début : les modifier ensuite ne change pas l'examen. */
@Repository
@Transactional
class ExamStore {

    /** Question ou exercice tiré au sort : l'un des deux est nul. */
    record NewItem(UUID courseId, String course, UUID questionId, AskedQuestion question, ExerciseBank.Given exercise) {
    }

    /** Temps laissé à une dernière réponse envoyée juste avant la fin. */
    private static final int GRACE_SECONDS = 5;

    private static final String ITEMS = """
            select i.*,
                   exists (select 1 from document d where d.owner_id = i.owner_id
                           and d.id = (i.content -> 'source' ->> 'documentId')::uuid) as source_exists,
                   exists (select 1 from document d where d.owner_id = i.owner_id
                           and d.id = (i.content -> 'solution' -> 'teacher' ->> 'documentId')::uuid) as teacher_exists
            from exam_item i where i.owner_id = :owner and (:exam::uuid is null or i.exam_id = :exam)
            order by i.exam_id, i.number
            """;

    private final JdbcClient jdbc;
    private final JsonMapper json;

    ExamStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    UUID start(UUID ownerId, String title, int minutes, List<NewItem> items) {
        UUID id = UUID.randomUUID();
        try {
            jdbc.sql("insert into exam (id, owner_id, title, minutes, started_at) values (?, ?, ?, ?, clock_timestamp())")
                    .params(id, ownerId, title, minutes).update();
        } catch (DuplicateKeyException e) {
            throw new InvalidRequestException("Un examen est déjà en cours. Termine-le ou abandonne-le d'abord.");
        }
        int number = 0;
        for (NewItem item : items) {
            boolean question = item.question() != null;
            jdbc.sql("""
                    insert into exam_item (exam_id, owner_id, number, kind, course_id, question_id, exercise_id, course, content)
                    values (:exam, :owner, :number, :kind, :courseId, :question, :exercise, :course, :content::jsonb)
                    """).param("exam", id).param("owner", ownerId).param("number", ++number)
                    .param("kind", question ? "QUESTION" : "EXERCISE").param("courseId", item.courseId())
                    .param("question", item.questionId(), Types.OTHER)
                    .param("exercise", question ? null : item.exercise().exerciseId(), Types.OTHER)
                    .param("course", item.course())
                    .param("content", json.writeValueAsString(question ? item.question() : item.exercise())).update();
        }
        return id;
    }

    /** Le plus récent d'abord. */
    @Transactional(readOnly = true)
    List<Exam> list(UUID ownerId) {
        return read(ownerId, null, "");
    }

    @Transactional(readOnly = true)
    Exam get(UUID ownerId, UUID id) {
        return one(ownerId, id, "");
    }

    /** Questions et exercices déjà donnés dans un examen. */
    @Transactional(readOnly = true)
    Set<UUID> given(UUID ownerId) {
        return new HashSet<>(jdbc.sql("""
                select distinct coalesce(question_id, exercise_id) from exam_item
                where owner_id = ? and coalesce(question_id, exercise_id) is not null
                """).param(ownerId).query(UUID.class).list());
    }

    /** {@code chosen} vide efface la réponse d'une question. {@code answer} ne sert qu'aux exercices. */
    void answer(UUID ownerId, UUID id, int number, List<Integer> chosen, String answer) {
        Exam exam = one(ownerId, id, " for update");
        if (exam.finishedAt() != null || Instant.now().isAfter(exam.deadline().plusSeconds(GRACE_SECONDS))) {
            throw new InvalidRequestException("L'examen est terminé : cette réponse n'a pas été enregistrée. Recharge la page.");
        }
        Exam.Item item = item(exam, number);
        if (item.question() == null) {
            jdbc.sql("update exam_item set answer = ? where exam_id = ? and owner_id = ? and number = ?")
                    .params(answer == null ? "" : answer, id, ownerId, number).update();
        } else {
            boolean none = chosen == null || chosen.isEmpty();
            jdbc.sql("update exam_item set chosen = :chosen where exam_id = :id and owner_id = :owner and number = :number")
                    .param("chosen", none ? null : item.question().usable(chosen).toArray(Integer[]::new), Types.ARRAY)
                    .param("id", id).param("owner", ownerId).param("number", number).update();
        }
    }

    /** Corrige les questions. Une question sans réponse compte comme fausse. Sans effet sur un examen déjà terminé. */
    void finish(UUID ownerId, UUID id) {
        Exam exam = one(ownerId, id, " for update");
        if (exam.finishedAt() != null) {
            return;
        }
        Instant now = Instant.now();
        OffsetDateTime end = (now.isAfter(exam.deadline()) ? exam.deadline() : now).atOffset(ZoneOffset.UTC);
        for (Exam.Item item : exam.items()) {
            if (item.question() != null) {
                jdbc.sql("update exam_item set score = ?, evaluated_at = ? where exam_id = ? and owner_id = ? and number = ?")
                        .params(item.question().solvedBy(item.chosen()) ? 1.0 : 0.0, end, id, ownerId, item.number()).update();
            }
        }
        jdbc.sql("update exam set finished_at = ? where id = ? and owner_id = ?").params(end, id, ownerId).update();
    }

    /** Termine l'examen dont le temps est écoulé, même si la page était fermée. */
    void finishOverdue(UUID ownerId) {
        jdbc.sql("""
                select id from exam where owner_id = :owner and finished_at is null
                and started_at + make_interval(mins => minutes, secs => :grace) < clock_timestamp()
                """).param("owner", ownerId).param("grace", GRACE_SECONDS).query(UUID.class).list()
                .forEach(id -> finish(ownerId, id));
    }

    /** Évaluation d'un exercice par la personne. Elle peut se corriger, la date reste celle de la première. */
    void evaluate(UUID ownerId, UUID id, int number, double score) {
        Exam exam = one(ownerId, id, " for update");
        if (exam.finishedAt() == null) {
            throw new InvalidRequestException("Termine l'examen avant d'évaluer tes exercices.");
        }
        if (item(exam, number).exercise() == null) {
            throw new InvalidRequestException("Une question est corrigée automatiquement.");
        }
        jdbc.sql("""
                update exam_item set score = ?, evaluated_at = coalesce(evaluated_at, clock_timestamp())
                where exam_id = ? and owner_id = ? and number = ?
                """).params(score, id, ownerId, number).update();
    }

    void delete(UUID ownerId, UUID id) {
        if (jdbc.sql("delete from exam where id = ? and owner_id = ?").params(id, ownerId).update() == 0) {
            throw missing();
        }
    }

    /** Moment où chaque question ou exercice a été évalué, par examen et par numéro. */
    @Transactional(readOnly = true)
    Map<UUID, Map<Integer, Instant>> evaluationTimes(UUID ownerId) {
        record Time(UUID examId, int number, OffsetDateTime evaluatedAt) {
        }
        return jdbc.sql("select exam_id, number, evaluated_at from exam_item where owner_id = ? and evaluated_at is not null")
                .param(ownerId).query(Time.class).list().stream().collect(Collectors.groupingBy(Time::examId,
                        Collectors.toMap(Time::number, time -> time.evaluatedAt().toInstant())));
    }

    private static Exam.Item item(Exam exam, int number) {
        return exam.items().stream().filter(i -> i.number() == number).findFirst()
                .orElseThrow(() -> new NotFoundException("Cette question n'est pas dans l'examen."));
    }

    private Exam one(UUID ownerId, UUID id, String lock) {
        return read(ownerId, id, lock).stream().findFirst().orElseThrow(ExamStore::missing);
    }

    private List<Exam> read(UUID ownerId, UUID id, String lock) {
        record Header(UUID id, String title, int minutes, Instant startedAt, Instant finishedAt) {
        }
        // Les examens d'abord : avec un verrou, les réponses sont lues une fois l'envoi précédent terminé.
        List<Header> headers = jdbc.sql("select * from exam where owner_id = :owner and (:exam::uuid is null or id = :exam) "
                + "order by started_at desc" + lock).param("owner", ownerId).param("exam", id)
                .query((row, index) -> new Header(row.getObject("id", UUID.class), row.getString("title"),
                        row.getInt("minutes"), instant(row, "started_at"), instant(row, "finished_at"))).list();
        Map<UUID, List<Exam.Item>> items = new HashMap<>();
        jdbc.sql(ITEMS).param("owner", ownerId).param("exam", id).query(row -> {
            items.computeIfAbsent(row.getObject("exam_id", UUID.class), key -> new ArrayList<>()).add(item(row));
        });
        return headers.stream().map(h -> new Exam(h.id(), h.title(), h.minutes(), h.startedAt(), h.finishedAt(),
                items.getOrDefault(h.id(), List.of()))).toList();
    }

    private Exam.Item item(ResultSet row) throws SQLException {
        AskedQuestion question = null;
        ExerciseBank.Given exercise = null;
        if (row.getString("kind").equals("QUESTION")) {
            question = json.readValue(row.getString("content"), AskedQuestion.class);
            question = question.withSource(known(question.source(), row.getBoolean("source_exists")));
        } else {
            exercise = json.readValue(row.getString("content"), ExerciseBank.Given.class);
            exercise = exercise.withSources(known(exercise.source(), row.getBoolean("source_exists")),
                    known(exercise.solution().teacher(), row.getBoolean("teacher_exists")));
        }
        Array chosen = row.getArray("chosen");
        return new Exam.Item(row.getInt("number"), row.getObject("course_id", UUID.class), row.getString("course"),
                row.getObject(question == null ? "exercise_id" : "question_id", UUID.class), question, exercise,
                chosen == null ? null : List.of((Integer[]) chosen.getArray()), row.getString("answer"),
                row.getObject("score", Double.class));
    }

    private static Source known(Source source, boolean exists) {
        return source == null || exists ? source : source.unlinked();
    }

    private static NotFoundException missing() {
        return new NotFoundException("Cet examen n'existe pas ou a été supprimé.");
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        OffsetDateTime time = row.getObject(column, OffsetDateTime.class);
        return time == null ? null : time.toInstant();
    }
}
