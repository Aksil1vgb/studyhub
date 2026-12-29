package fr.studyhub.flashcard;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.ResourceStore;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;

import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Le propriétaire est toujours un paramètre : un modèle propose des cartes hors de toute requête. */
@Repository
@Transactional
class FlashcardStore {

    /** @param next jour de la prochaine révision après aujourd'hui, ou nul */
    record Counts(int due, int fresh, int reviewedToday, int startedToday, LocalDate next) {
    }

    private static final String CARDS = "select f.*, r.course_id, r.origin, r.edited, " + ResourceStore.SOURCE_COLUMNS + """
            , (select count(*) from flashcard_review v where v.flashcard_id = f.id) as reviews
            from flashcard f join learning_resource r on r.id = f.id
            left join resource_source s on s.resource_id = f.id
            """;

    /** Cartes révisables : gardées, dans une matière qui n'est pas archivée, et dans le cours demandé s'il y en a un. */
    private static final String ACTIVE = """
            f.owner_id = :owner and f.status = 'KEPT' and (:course::uuid is null or r.course_id = :course)
            and exists (select 1 from course c join subject b on b.id = c.subject_id
                        where c.id = r.course_id and b.archived_at is null)
            """;

    private final JdbcClient jdbc;
    private final ResourceStore resources;

    FlashcardStore(JdbcClient jdbc, ResourceStore resources) {
        this.jdbc = jdbc;
        this.resources = resources;
    }

    /** Cartes écartées comprises. */
    @Transactional(readOnly = true)
    List<Flashcard> list(UUID ownerId, UUID courseId) {
        return jdbc.sql(CARDS + " where f.owner_id = ? and r.course_id = ? order by r.created_at, f.id")
                .params(ownerId, courseId).query(FlashcardStore::card).list();
    }

    @Transactional(readOnly = true)
    Flashcard get(UUID ownerId, UUID id) {
        return jdbc.sql(CARDS + " where f.owner_id = ? and f.id = ?").params(ownerId, id).query(FlashcardStore::card)
                .optional().orElseThrow(() -> new NotFoundException("Cette carte n'existe pas ou a été supprimée."));
    }

    UUID insert(UUID ownerId, UUID courseId, Origin origin, Source source, String question, String answer,
            String explanation) {
        UUID id = resources.insert(ownerId, courseId, origin, source);
        jdbc.sql("""
                insert into flashcard (id, owner_id, question, answer, explanation, status)
                values (:id, :owner, :question, :answer, :explanation, :status)
                """).param("id", id).param("owner", ownerId).param("question", question).param("answer", answer)
                .param("explanation", explanation)
                .param("status", (origin == Origin.USER ? Flashcard.Status.KEPT : Flashcard.Status.PROPOSED).name()).update();
        return id;
    }

    void update(UUID ownerId, Flashcard old, String question, String answer, String explanation) {
        jdbc.sql("""
                update flashcard set question = :question, answer = :answer, explanation = :explanation
                where id = :id and owner_id = :owner
                """).param("question", question).param("answer", answer).param("explanation", explanation)
                .param("id", old.id()).param("owner", ownerId).update();
        if (!question.equals(old.question()) || !answer.equals(old.answer()) || !explanation.equals(old.explanation())) {
            resources.markEdited(ownerId, old.id());
        }
    }

    /** Une carte déjà gardée ne change pas : elle se supprime. */
    void sort(UUID ownerId, UUID courseId, List<UUID> ids, Flashcard.Status status) {
        jdbc.sql("""
                update flashcard f set status = :status from learning_resource r
                where r.id = f.id and f.owner_id = :owner and r.course_id = :course and f.id = any(:ids) and f.status <> 'KEPT'
                """).param("status", status.name()).param("owner", ownerId).param("course", courseId)
                .param("ids", ids.toArray(UUID[]::new)).update();
    }

    void delete(UUID ownerId, UUID id) {
        get(ownerId, id);
        resources.delete(ownerId, id);
    }

    // --- Révisions

    @Transactional(readOnly = true)
    List<Fsrs.Review> reviews(UUID ownerId, UUID id) {
        return jdbc.sql("select day, rating from flashcard_review where owner_id = ? and flashcard_id = ? order by number")
                .params(ownerId, id).query((row, index) -> new Fsrs.Review(row.getObject("day", LocalDate.class),
                        Rating.of(row.getInt("rating")))).list();
    }

    /** Révisions passées de plusieurs cartes, lues en une fois. Une carte jamais révisée est absente. */
    @Transactional(readOnly = true)
    Map<UUID, List<Fsrs.Review>> reviews(UUID ownerId, List<UUID> ids) {
        Map<UUID, List<Fsrs.Review>> reviews = new HashMap<>();
        jdbc.sql("select flashcard_id, day, rating from flashcard_review where owner_id = ? and flashcard_id = any(?) order by number")
                .params(ownerId, ids.toArray(UUID[]::new)).query((RowCallbackHandler) row -> reviews
                        .computeIfAbsent(row.getObject("flashcard_id", UUID.class), id -> new ArrayList<>())
                        .add(new Fsrs.Review(row.getObject("day", LocalDate.class), Rating.of(row.getInt("rating")))));
        return reviews;
    }

    /** {@code number} : rang attendu de cette révision. Un double envoi ou un onglet périmé est refusé. */
    void review(UUID ownerId, UUID id, int number, Fsrs.Review review) {
        jdbc.sql("select 1 from flashcard where id = ? and owner_id = ? for update").params(id, ownerId)
                .query(Integer.class).optional();
        if (reviews(ownerId, id).size() != number - 1) {
            throw new InvalidRequestException("Cette carte a déjà été révisée ailleurs. Recharge la page.");
        }
        jdbc.sql("insert into flashcard_review (flashcard_id, owner_id, number, rating, day) values (?, ?, ?, ?, ?)")
                .params(id, ownerId, number, review.rating().number(), review.day()).update();
        reschedule(ownerId, id);
    }

    /** Recalcule la prochaine révision à partir de toutes les précédentes, au moins une. */
    void reschedule(UUID ownerId, UUID id) {
        Fsrs.Schedule schedule = Fsrs.replay(reviews(ownerId, id));
        jdbc.sql("update flashcard set due_on = ?, stability = ?, difficulty = ? where id = ?")
                .params(schedule.dueOn(), schedule.memory().stability(), schedule.memory().difficulty(), id).update();
    }

    @Transactional(readOnly = true)
    List<Flashcard> due(UUID ownerId, UUID courseId, LocalDate day) {
        return jdbc.sql(CARDS + " where " + ACTIVE + " and f.due_on <= :day order by f.due_on, f.stability, f.id")
                .param("owner", ownerId).param("course", courseId).param("day", day).query(FlashcardStore::card).list();
    }

    /** Cartes jamais révisées, dans l'ordre de leur création. */
    @Transactional(readOnly = true)
    List<Flashcard> fresh(UUID ownerId, UUID courseId, int limit) {
        return jdbc.sql(CARDS + " where " + ACTIVE + " and f.due_on is null order by r.created_at, f.id limit :limit")
                .param("owner", ownerId).param("course", courseId).param("limit", limit).query(FlashcardStore::card).list();
    }

    @Transactional(readOnly = true)
    Counts counts(UUID ownerId, UUID courseId, LocalDate day) {
        return jdbc.sql("select count(*) filter (where f.due_on <= :day)::int as due, "
                + "count(*) filter (where f.due_on is null)::int as fresh, "
                + "count(*) filter (where v.today)::int as reviewed_today, count(*) filter (where v.started)::int as started_today, "
                + "min(f.due_on) filter (where f.due_on > :day) as next "
                + "from flashcard f join learning_resource r on r.id = f.id left join ("
                + "select flashcard_id, true as today, bool_or(number = 1) as started from flashcard_review "
                + "where owner_id = :owner and day = :day group by flashcard_id) v on v.flashcard_id = f.id where " + ACTIVE)
                .param("owner", ownerId).param("course", courseId).param("day", day).query(Counts.class).single();
    }

    @Transactional(readOnly = true)
    List<CardCalendar.CourseCards> byCourse(UUID ownerId, LocalDate today) {
        return jdbc.sql("select r.course_id, count(*)::int as cards, count(*) filter (where f.due_on is null)::int as fresh, "
                + "count(*) filter (where f.due_on <= :day)::int as due, count(*) filter (where f.due_on < :day - 7)::int as late, "
                + "max(v.day) as last_review from flashcard f join learning_resource r on r.id = f.id left join ("
                + "select flashcard_id, max(day) as day from flashcard_review where owner_id = :owner group by flashcard_id"
                + ") v on v.flashcard_id = f.id where " + ACTIVE
                + " group by r.course_id")
                .param("owner", ownerId).param("course", null).param("day", today).query(CardCalendar.CourseCards.class).list();
    }

    @Transactional(readOnly = true)
    List<CardCalendar.DayCards> planned(UUID ownerId, LocalDate today, LocalDate until) {
        return jdbc.sql("select greatest(f.due_on, :day) as day, r.course_id, count(*)::int as cards "
                + "from flashcard f join learning_resource r on r.id = f.id where " + ACTIVE
                + " and f.due_on <= :until group by 1, 2 order by 1, 3 desc")
                .param("owner", ownerId).param("course", null).param("day", today).param("until", until)
                .query(CardCalendar.DayCards.class).list();
    }

    private static Flashcard card(ResultSet row, int index) throws SQLException {
        return new Flashcard(row.getObject("id", UUID.class), row.getObject("course_id", UUID.class),
                row.getString("question"), row.getString("answer"), row.getString("explanation"),
                Flashcard.Status.valueOf(row.getString("status")), Origin.valueOf(row.getString("origin")),
                row.getBoolean("edited"), ResourceStore.source(row), row.getObject("due_on", LocalDate.class),
                row.getInt("reviews"));
    }
}
