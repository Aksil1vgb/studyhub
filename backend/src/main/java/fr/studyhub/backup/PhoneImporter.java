package fr.studyhub.backup;

import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import fr.studyhub.exercise.ExerciseBank;
import fr.studyhub.flashcard.ReviewMerger;
import fr.studyhub.notification.Notice;
import fr.studyhub.quiz.AskedQuestion;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.UnusableFileException;

import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Ajoute ici le travail fait sur le téléphone. Les deux ont pu avancer chacun de leur côté : rien n'est remplacé en bloc.
 * Un changement déjà reçu n'est pas relu, donc le même fichier peut être importé deux fois.
 */
@Service
class PhoneImporter {

    /**
     * Ce qui a été ajouté ou complété.
     *
     * @param known tout était déjà arrivé
     * @param missing éléments d'un cours, d'une carte ou d'un exercice supprimé ici
     */
    record Result(boolean known, int reviews, int quizzes, int exercises, int exams, int notes, long seconds, int missing) {

        /** Ce qui s'est ajouté, en quelques mots. */
        List<String> news() {
            List<String> news = new ArrayList<>();
            add(news, reviews, "révision", "révisions");
            add(news, quizzes, "série de QCM", "séries de QCM");
            add(news, exercises, "exercice", "exercices");
            add(news, exams, "examen blanc", "examens blancs");
            add(news, notes, "note", "notes");
            if (seconds >= 60) {
                news.add(seconds / 60 + " min d'étude");
            }
            return news;
        }

        private static void add(List<String> news, int number, String singular, String plural) {
            if (number > 0) {
                news.add(Notice.count(number, singular, plural));
            }
        }
    }

    private static final class Counts {
        private int quizzes;
        private int exercises;
        private int exams;
        private int notes;
        private long seconds;
        private int missing;
    }

    private static final int TITLE_LENGTH = 200;
    /** Entre deux réponses écrites séparément à un même exercice. */
    private static final String BOTH = "\n\n--- Écrit sur le téléphone ---\n\n";
    private static final TypeReference<List<Integer>> RANKS = new TypeReference<>() {
    };

    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final ReviewMerger reviews;
    private final TransactionTemplate transaction;

    PhoneImporter(JdbcClient jdbc, JsonMapper json, ReviewMerger reviews, TransactionTemplate transaction) {
        this.jdbc = jdbc;
        this.json = json;
        this.reviews = reviews;
        this.transaction = transaction;
    }

    /** Tout est ajouté, ou rien. */
    Result add(UUID owner, PhoneFile file) {
        if (file.format() == null || file.device() == null || file.last() == null || file.changes() == null) {
            throw new UnusableFileException("Ce fichier n'est pas une progression du téléphone. "
                    + "Choisis celui que tu as enregistré dans les paramètres de l'application.");
        }
        if (file.format() > PhoneFile.FORMAT) {
            throw new UnusableFileException(
                    "Ce fichier vient d'une application plus récente. Mets d'abord à jour StudyHub sur cet ordinateur.");
        }
        try {
            return transaction.execute(status -> new Import(owner, file).run());
        } catch (DataAccessException | JacksonException | DateTimeException | IllegalArgumentException | NullPointerException e) {
            UnusableFileException damaged = new UnusableFileException(
                    "Ce fichier est incomplet ou abîmé. Rien n'a été changé dans StudyHub.");
            damaged.initCause(e);
            throw damaged;
        }
    }

    /** Un import, dans une transaction. */
    private final class Import {

        private final UUID owner;
        private final UUID device;
        private final long last;
        private final Map<String, List<PhoneFile.Change>> fresh = new LinkedHashMap<>();
        private final Counts counts = new Counts();

        Import(UUID owner, PhoneFile file) {
            this.owner = owner;
            this.device = file.device();
            // Deux imports en même temps passent l'un après l'autre.
            jdbc.sql("insert into phone_import (owner_id, device_id, last_change) values (?, ?, 0) on conflict do nothing")
                    .params(owner, device).update();
            long received = jdbc.sql("select last_change from phone_import where owner_id = ? and device_id = ? for update")
                    .params(owner, device).query(Long.class).single();
            this.last = Math.max(received, file.last());
            for (PhoneFile.Change change : file.changes()) {
                if (change.number() > received) {
                    fresh.computeIfAbsent(change.table(), table -> new ArrayList<>()).add(change);
                }
            }
        }

        Result run() {
            if (fresh.isEmpty()) {
                return new Result(true, 0, 0, 0, 0, 0, 0, 0);
            }
            var merged = reviews.merge(owner, of("flashcard_review").stream().map(c -> new ReviewMerger.Past(c.id("flashcard_id"),
                    c.row().path("rating").asInt(), LocalDate.parse(c.text("day")), instant(c.text("reviewed_at")))).toList());
            counts.missing += merged.missing();
            of("study_time").forEach(this::addTime);
            of("document_reading").forEach(this::addReading);
            of("course_note").forEach(this::addNote);
            of("exercise_attempt").forEach(this::addAttempt);
            families("quiz_attempt", "quiz_answer").forEach(this::addQuiz);
            families("exam", "exam_item").forEach(this::addExam);
            jdbc.sql("update phone_import set last_change = ?, imported_at = now() where owner_id = ? and device_id = ?")
                    .params(last, owner, device).update();
            return new Result(false, merged.added(), counts.quizzes, counts.exercises, counts.exams, counts.notes,
                    counts.seconds, counts.missing);
        }

        private List<PhoneFile.Change> of(String table) {
            return fresh.getOrDefault(table, List.of());
        }

        private boolean exists(String table, UUID id) {
            return id != null && jdbc.sql("select exists (select 1 from " + table + " where id = ? and owner_id = ?)")
                    .params(id, owner).query(Boolean.class).single();
        }

        // --- Temps d'étude et lecture

        private void addTime(PhoneFile.Change change) {
            UUID course = change.id("course_id");
            if (!exists("course", course)) {
                return;
            }
            LocalDate day = LocalDate.parse(change.text("day"));
            int total = Math.min(86_400, change.row().path("seconds").asInt());
            int received = jdbc.sql("""
                    select seconds from phone_study_time where owner_id = ? and device_id = ? and course_id = ? and day = ?
                    """).params(owner, device, course, day).query(Integer.class).optional().orElse(0);
            if (total <= received) {
                return;
            }
            jdbc.sql("""
                    insert into phone_study_time (owner_id, device_id, course_id, day, seconds) values (?, ?, ?, ?, ?)
                    on conflict (owner_id, device_id, course_id, day) do update set seconds = excluded.seconds
                    """).params(owner, device, course, day, total).update();
            jdbc.sql("""
                    insert into study_time (owner_id, course_id, day, seconds) values (?, ?, ?, ?)
                    on conflict (course_id, day) do update set seconds = least(86400, study_time.seconds + excluded.seconds)
                    """).params(owner, course, day, total - received).update();
            counts.seconds += total - received;
        }

        /** La dernière page ouverte l'emporte, sur l'un ou l'autre appareil. */
        private void addReading(PhoneFile.Change change) {
            if (exists("document", change.id("document_id"))) {
                jdbc.sql("""
                        insert into document_reading (owner_id, document_id, last_page, opened_at)
                        select :owner, document_id, last_page, opened_at from jsonb_populate_record(null::document_reading, :row::jsonb)
                        on conflict (document_id) do update set last_page = excluded.last_page, opened_at = excluded.opened_at
                        where excluded.opened_at > document_reading.opened_at
                        """).param("owner", owner).param("row", change.row().toString()).update();
            }
        }

        // --- Notes

        private record Note(UUID id, String title, String content, int version) {
        }

        private record Received(UUID targetId, int version) {
        }

        /** Une note changée des deux côtés est gardée deux fois : aucun texte ne disparaît. */
        private void addNote(PhoneFile.Change change) {
            UUID id = change.parent();
            Note original = note(id);
            Received received = jdbc.sql("""
                    select target_id, version from phone_note where owner_id = ? and device_id = ? and note_id = ?
                    """).params(owner, device, id).query(Received.class).optional().orElse(null);
            Integer base = change.deleted() || change.text("base") == null ? null : change.row().path("base").asInt();
            // Note d'ici qui n'a pas changé depuis que le téléphone l'a lue ou envoyée.
            Note same = original != null && base != null && original.version() == base ? original : null;
            if (same == null && received != null) {
                Note target = note(received.targetId());
                same = target != null && target.version() == received.version() ? target : null;
            }
            if (change.deleted() || change.row().path("deleted").asBoolean(false)) {
                if (same != null) {
                    jdbc.sql("delete from course_note where id = ? and owner_id = ?").params(same.id(), owner).update();
                    counts.notes++;
                }
                return;
            }
            String title = change.text("title");
            String content = change.text("content");
            if (same == null && original != null && original.title().equals(title) && original.content().equals(content)) {
                same = original;
            }
            UUID target;
            if (same != null) {
                target = same.id();
                jdbc.sql("""
                        update course_note set title = ?, content = ?, updated_at = ?::timestamptz, version = version + 1
                        where id = ? and owner_id = ?
                        """).params(title, content, change.text("updated_at"), target, owner).update();
            } else {
                if (!exists("course", change.id("course_id"))) {
                    counts.missing++;
                    return;
                }
                target = original == null ? free("course_note", id) : UUID.randomUUID();
                if (original != null) {
                    title = (title.isBlank() ? "Note sans titre" : title) + " (téléphone)";
                    title = title.substring(0, Math.min(title.length(), TITLE_LENGTH));
                }
                jdbc.sql("""
                        insert into course_note (id, owner_id, course_id, title, content, version, created_at, updated_at)
                        values (?, ?, ?, ?, ?, 0, ?::timestamptz, ?::timestamptz)
                        """).params(target, owner, change.id("course_id"), title, content,
                                change.text(original == null ? "created_at" : "updated_at"),
                                change.text("updated_at")).update();
            }
            counts.notes++;
            jdbc.sql("""
                    insert into phone_note (owner_id, device_id, note_id, target_id, version)
                    select owner_id, ?, ?, id, version from course_note where id = ?
                    on conflict (owner_id, device_id, note_id) do update set target_id = excluded.target_id, version = excluded.version
                    """).params(device, id, target).update();
        }

        private Note note(UUID id) {
            return jdbc.sql("select id, title, content, version from course_note where id = ? and owner_id = ? for update")
                    .params(id, owner).query(Note.class).optional().orElse(null);
        }

        /** Un identifiant déjà pris ailleurs, par exemple dans un autre compte, est remplacé. */
        private UUID free(String table, UUID id) {
            return jdbc.sql("select exists (select 1 from " + table + " where id = ?)").param(id).query(Boolean.class).single()
                    ? UUID.randomUUID() : id;
        }

        // --- Exercices

        private record Attempt(UUID id, String answer, boolean finished) {
        }

        private record Sent(UUID targetId, String answer, String before) {
        }

        private void addAttempt(PhoneFile.Change change) {
            UUID id = change.parent();
            UUID exercise = change.id("exercise_id");
            if (!exists("exercise", exercise)) {
                counts.missing++;
                return;
            }
            String answer = change.text("answer");
            boolean finished = change.text("finished_at") != null;
            Sent sent = jdbc.sql("""
                    select target_id, answer, before from phone_answer where owner_id = ? and device_id = ? and attempt_id = ?
                    """).params(owner, device, id).query(Sent.class).optional().orElse(null);
            Attempt target = sent == null ? null : attempt("id = ?", sent.targetId());
            if (target == null) {
                target = attempt("id = ?", id);
            }
            if (target != null && target.finished()) {
                // Fini aussi ici : le résultat d'ici reste, et une autre réponse devient un autre essai.
                if (answer.isBlank() || answer.equals(target.answer()) || sent != null && answer.equals(sent.answer())) {
                    return;
                }
                target = null;
            }
            if (target == null && !finished) {
                // Un seul essai en cours par exercice.
                target = attempt("finished_at is null and exercise_id = ?", exercise);
            }
            UUID to = target == null ? free("exercise_attempt", id) : target.id();
            String before = "";
            if (target != null && sent != null && target.answer().equals(sent.answer())) {
                before = sent.before();
            } else if (target != null && !target.answer().isBlank() && !target.answer().equals(answer)
                    && !target.answer().equals(change.text("base"))) {
                // Écrit ici, et le téléphone ne l'avait pas sous les yeux.
                before = target.answer() + BOTH;
            }
            String text = answer.isBlank() && !before.isEmpty() ? target.answer() : before + answer;
            jdbc.sql("""
                    insert into exercise_attempt (id, owner_id, exercise_id, answer, hint_seen, started_at, revealed_at, result, finished_at)
                    values (:id, :owner, :exercise, :answer, :hint, :started::timestamptz, :revealed::timestamptz, :result, :finished::timestamptz)
                    on conflict (id) do update set answer = excluded.answer, hint_seen = exercise_attempt.hint_seen or excluded.hint_seen,
                        revealed_at = coalesce(exercise_attempt.revealed_at, excluded.revealed_at),
                        result = excluded.result, finished_at = excluded.finished_at
                    """).param("id", to).param("owner", owner).param("exercise", exercise).param("answer", text)
                    .param("hint", change.row().path("hint_seen").asBoolean(false)).param("started", change.text("started_at"))
                    .param("revealed", change.text("revealed_at")).param("result", change.text("result"))
                    .param("finished", change.text("finished_at")).update();
            jdbc.sql("""
                    insert into phone_answer (owner_id, device_id, attempt_id, target_id, answer, before) values (?, ?, ?, ?, ?, ?)
                    on conflict (owner_id, device_id, attempt_id) do update
                    set target_id = excluded.target_id, answer = excluded.answer, before = excluded.before
                    """).params(owner, device, id, to, text, before).update();
            counts.exercises++;
        }

        private Attempt attempt(String condition, UUID id) {
            return jdbc.sql("select id, answer, finished_at is not null as finished from exercise_attempt where " + condition
                    + " and owner_id = ? for update").params(id, owner).query(Attempt.class).optional().orElse(null);
        }

        // --- QCM et examens

        /** Série ou examen, avec ses réponses. {@code head} est nul s'il n'a pas changé lui-même. */
        private record Family(UUID id, PhoneFile.Change head, List<PhoneFile.Change> items) {
        }

        private List<Family> families(String table, String itemTable) {
            Map<UUID, Family> all = new LinkedHashMap<>();
            for (PhoneFile.Change head : of(table)) {
                all.put(head.parent(), new Family(head.parent(), head, new ArrayList<>()));
            }
            for (PhoneFile.Change item : of(itemTable)) {
                if (!item.deleted()) {
                    all.computeIfAbsent(item.parent(), id -> new Family(id, null, new ArrayList<>())).items().add(item);
                }
            }
            return List.copyOf(all.values());
        }

        /** Vrai si terminé ici, faux si en cours, nul si absent. */
        private Boolean finished(String table, UUID id) {
            return jdbc.sql("select finished_at is not null from " + table + " where id = ? and owner_id = ? for update")
                    .params(id, owner).query(Boolean.class).optional().orElse(null);
        }

        private void addQuiz(Family quiz) {
            Boolean finished = finished("quiz_attempt", quiz.id());
            if (Boolean.TRUE.equals(finished)) {
                return;
            }
            PhoneFile.Change head = quiz.head();
            if (head != null && head.deleted()) {
                jdbc.sql("delete from quiz_attempt where id = ? and owner_id = ?").params(quiz.id(), owner).update();
                return;
            }
            if (finished == null) {
                if (head == null || !exists("course", head.id("course_id"))) {
                    counts.missing++;
                    return;
                }
                jdbc.sql("insert into quiz_attempt (id, owner_id, course_id, immediate, started_at) values (?, ?, ?, ?, ?::timestamptz)")
                        .params(quiz.id(), owner, head.id("course_id"), head.row().path("immediate").asBoolean(),
                                head.text("started_at")).update();
            }
            for (PhoneFile.Change item : quiz.items()) {
                AskedQuestion question = json.treeToValue(item.row().path("content"), AskedQuestion.class);
                UUID questionId = item.id("question_id");
                // Une réponse déjà donnée ici reste si le téléphone n'en a pas, ou si elle est déjà corrigée.
                jdbc.sql("""
                        insert into quiz_answer (attempt_id, owner_id, number, question_id, content, chosen, correct, answered_at)
                        values (:id, :owner, :number, :question::uuid, :content::jsonb, :chosen::integer[], :correct::boolean, :at::timestamptz)
                        on conflict (attempt_id, number) do update
                        set chosen = excluded.chosen, correct = excluded.correct, answered_at = excluded.answered_at
                        where quiz_answer.correct is null and (excluded.chosen is not null or quiz_answer.chosen is null)
                        """).param("id", quiz.id()).param("owner", owner).param("number", item.row().path("number").asInt())
                        .param("question", exists("quiz_question", questionId) ? questionId.toString() : null)
                        .param("content", json.writeValueAsString(question)).param("chosen", chosen(item, question))
                        .param("correct", item.text("correct")).param("at", item.text("answered_at")).update();
            }
            String end = head == null ? null : head.text("finished_at");
            if (end != null) {
                for (Answer answer : answers("select number, content::text as content, chosen from quiz_answer "
                        + "where attempt_id = ? and owner_id = ? and correct is null", quiz.id())) {
                    jdbc.sql("""
                            update quiz_answer set correct = ?, answered_at = coalesce(answered_at, ?::timestamptz)
                            where attempt_id = ? and number = ?
                            """).params(answer.solved(), end, quiz.id(), answer.number()).update();
                }
                jdbc.sql("update quiz_attempt set finished_at = ?::timestamptz where id = ?").params(end, quiz.id()).update();
            }
            counts.quizzes++;
        }

        private void addExam(Family exam) {
            Boolean finished = finished("exam", exam.id());
            PhoneFile.Change head = exam.head();
            if (Boolean.TRUE.equals(finished)) {
                long scored = exam.items().stream().filter(item -> score(exam.id(), item)).count();
                counts.exams += scored > 0 ? 1 : 0;
                return;
            }
            if (head != null && head.deleted()) {
                jdbc.sql("delete from exam where id = ? and owner_id = ?").params(exam.id(), owner).update();
                return;
            }
            if (finished == null) {
                if (head == null) {
                    counts.missing++;
                    return;
                }
                String end = head.text("finished_at");
                if (end == null && jdbc.sql("select exists (select 1 from exam where owner_id = ? and finished_at is null)")
                        .param(owner).query(Boolean.class).single()) {
                    throw new InvalidRequestException("Un examen est en cours sur le téléphone et un autre sur cet ordinateur. "
                            + "Termine l'un des deux, puis enregistre et importe à nouveau ta progression.");
                }
                jdbc.sql("""
                        insert into exam (id, owner_id, title, minutes, started_at, finished_at)
                        values (?, ?, ?, ?, ?::timestamptz, ?::timestamptz)
                        """).params(exam.id(), owner, head.text("title"), head.row().path("minutes").asInt(),
                                head.text("started_at"), end).update();
            }
            exam.items().forEach(item -> addExamItem(exam.id(), item));
            String end = head == null ? null : head.text("finished_at");
            if (end != null) {
                for (Answer answer : answers("select number, content::text as content, chosen from exam_item "
                        + "where exam_id = ? and owner_id = ? and kind = 'QUESTION'", exam.id())) {
                    jdbc.sql("update exam_item set score = ?, evaluated_at = ?::timestamptz where exam_id = ? and number = ?")
                            .params(answer.solved() ? 1.0 : 0.0, end, exam.id(), answer.number()).update();
                }
                jdbc.sql("update exam set finished_at = ?::timestamptz where id = ?").params(end, exam.id()).update();
            }
            counts.exams++;
        }

        private void addExamItem(UUID exam, PhoneFile.Change item) {
            boolean question = "QUESTION".equals(item.text("kind"));
            var content = item.row().path("content");
            // Relu avec la forme attendue : un fichier abîmé ne doit pas empêcher d'ouvrir l'examen plus tard.
            Object given = question ? json.treeToValue(content, AskedQuestion.class)
                    : json.treeToValue(content, ExerciseBank.Given.class);
            UUID course = item.id("course_id");
            UUID questionId = item.id("question_id");
            UUID exercise = item.id("exercise_id");
            jdbc.sql("""
                    insert into exam_item (exam_id, owner_id, number, kind, course_id, question_id, exercise_id, course, content,
                                           chosen, answer, score, evaluated_at)
                    values (:id, :owner, :number, :kind, :courseId::uuid, :question::uuid, :exercise::uuid, :course, :content::jsonb,
                            :chosen::integer[], :answer, :score::double precision, :at::timestamptz)
                    on conflict (exam_id, number) do update
                    set chosen = coalesce(excluded.chosen, exam_item.chosen),
                        answer = case when btrim(excluded.answer) = '' then exam_item.answer else excluded.answer end,
                        score = excluded.score, evaluated_at = excluded.evaluated_at
                    """).param("id", exam).param("owner", owner).param("number", item.row().path("number").asInt())
                    .param("kind", item.text("kind")).param("courseId", exists("course", course) ? course.toString() : null)
                    .param("question", exists("quiz_question", questionId) ? questionId.toString() : null)
                    .param("exercise", exists("exercise", exercise) ? exercise.toString() : null)
                    .param("course", item.text("course")).param("content", json.writeValueAsString(given))
                    .param("chosen", question ? chosen(item, (AskedQuestion) given) : null).param("answer", item.text("answer"))
                    .param("score", item.text("score")).param("at", item.text("evaluated_at")).update();
        }

        /** Exercice d'un examen déjà terminé, évalué ensuite sur le téléphone. Seulement si c'est bien la même réponse. */
        private boolean score(UUID exam, PhoneFile.Change item) {
            return item.text("score") != null && jdbc.sql("""
                    update exam_item set score = ?::double precision, evaluated_at = coalesce(evaluated_at, ?::timestamptz)
                    where exam_id = ? and owner_id = ? and number = ? and kind = 'EXERCISE' and answer = ?
                    """).params(item.text("score"), item.text("evaluated_at"), exam, owner, item.row().path("number").asInt(),
                            item.text("answer")).update() > 0;
        }

        /** @param solved réponse juste. Sans réponse, elle compte comme fausse */
        private record Answer(int number, boolean solved) {
        }

        private List<Answer> answers(String query, UUID id) {
            return jdbc.sql(query).params(id, owner).query((row, index) -> {
                var chosen = row.getArray("chosen");
                return new Answer(row.getInt("number"), json.readValue(row.getString("content"), AskedQuestion.class)
                        .solvedBy(chosen == null ? null : List.of((Integer[]) chosen.getArray())));
            }).list();
        }

        /** Choix cochés, vérifiés, au format d'un tableau PostgreSQL. Nul sans réponse. */
        private String chosen(PhoneFile.Change item, AskedQuestion question) {
            List<Integer> ranks = item.row().path("chosen").isMissingNode() || item.row().path("chosen").isNull() ? null : json.convertValue(item.row().path("chosen"), RANKS);
            return ranks == null ? null : question.usable(ranks).toString().replace('[', '{').replace(']', '}');
        }
    }

    private static Instant instant(String text) {
        return OffsetDateTime.parse(text).toInstant();
    }
}
