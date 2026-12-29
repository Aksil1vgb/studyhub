package fr.studyhub.exercise;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.ResourceStore;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.json.JsonMapper;

/** Exercices et essais. Le propriétaire est toujours un paramètre : un modèle écrit hors de toute requête. */
@Repository
@Transactional
class ExerciseStore {

    private static final String EXERCISES = "select e.*, r.course_id, r.origin, r.edited, " + ResourceStore.SOURCE_COLUMNS + """
            , c.document_id as c_document_id, c.title as c_title, c.section as c_section, c.page_start as c_page_start,
              c.page_end as c_page_end, c.excerpt as c_excerpt
            from exercise e join learning_resource r on r.id = e.id
            left join resource_source s on s.resource_id = e.id
            left join exercise_correction c on c.exercise_id = e.id
            """;

    private final JdbcClient jdbc;
    private final ResourceStore resources;
    private final JsonMapper json;

    ExerciseStore(JdbcClient jdbc, ResourceStore resources, JsonMapper json) {
        this.jdbc = jdbc;
        this.resources = resources;
        this.json = json;
    }

    // --- Exercices

    /** Exercices écartés compris. */
    @Transactional(readOnly = true)
    List<Exercise> list(UUID ownerId, UUID courseId) {
        return jdbc.sql(EXERCISES + " where e.owner_id = ? and r.course_id = ? order by r.created_at, e.id")
                .params(ownerId, courseId).query(ExerciseStore::exercise).list();
    }

    @Transactional(readOnly = true)
    Exercise get(UUID ownerId, UUID id) {
        return jdbc.sql(EXERCISES + " where e.owner_id = ? and e.id = ?").params(ownerId, id).query(ExerciseStore::exercise)
                .optional().orElseThrow(() -> new NotFoundException("Cet exercice n'existe pas ou a été supprimé."));
    }

    /** Une correction inventée avec son énoncé est trop souvent fausse pour noter un examen, sauf si la personne l'a reprise. */
    private static final String CORRECTED = " (c.exercise_id is not null or e.solution <> '') and not e.discarded "
            + "and not (r.origin = 'AI' and e.guide_origin = 'AI') ";

    /** Exercices qui ont une correction, par cours et par difficulté. */
    @Transactional(readOnly = true)
    List<ExerciseBank.Count> counts(UUID ownerId) {
        return jdbc.sql("select r.course_id, e.difficulty, count(*)::int as exercises from exercise e "
                + "join learning_resource r on r.id = e.id left join exercise_correction c on c.exercise_id = e.id "
                + "where e.owner_id = ? and" + CORRECTED + "group by r.course_id, e.difficulty").param(ownerId)
                .query(ExerciseBank.Count.class).list();
    }

    /** Ceux de {@code last} en dernier. Sinon les jamais essayés d'abord, puis les plus anciens. À égalité, au hasard. */
    @Transactional(readOnly = true)
    List<Exercise> draw(UUID ownerId, UUID courseId, Difficulty difficulty, int count, Set<UUID> last) {
        return jdbc.sql(EXERCISES + " where e.owner_id = :owner and r.course_id = :course and" + CORRECTED + """
                 and (:difficulty::varchar is null or e.difficulty = :difficulty)
                 order by e.id = any(:last), (select max(started_at) from exercise_attempt a where a.exercise_id = e.id) nulls first, random()
                 limit :count
                """).param("last", last.toArray(UUID[]::new)).param("owner", ownerId).param("course", courseId)
                .param("difficulty", difficulty == null ? null : difficulty.name(), Types.VARCHAR).param("count", count)
                .query(ExerciseStore::exercise).list();
    }

    UUID insert(UUID ownerId, UUID courseId, Origin origin, Source source, String title, String statement) {
        UUID id = resources.insert(ownerId, courseId, origin, source);
        jdbc.sql("insert into exercise (id, owner_id, title, statement) values (?, ?, ?, ?)")
                .params(id, ownerId, title, statement).update();
        return id;
    }

    void rewrite(UUID ownerId, Exercise old, String title, String statement) {
        if (!title.equals(old.title()) || !statement.equals(old.statement())) {
            jdbc.sql("update exercise set title = ?, statement = ? where id = ? and owner_id = ?")
                    .params(title, statement, old.id(), ownerId).update();
            resources.markEdited(ownerId, old.id());
        }
    }

    /** Remplace les aides. Sans effet si l'exercice a été supprimé entre-temps. */
    void guide(UUID ownerId, UUID id, Difficulty difficulty, List<String> notions, Exercise.Guide guide, Origin origin) {
        jdbc.sql("""
                update exercise set difficulty = :difficulty, notions = :notions, hint = :hint, method = :method,
                       solution = :solution, mistakes = :mistakes, guide_origin = :origin
                where id = :id and owner_id = :owner
                """).param("difficulty", difficulty == null ? null : difficulty.name())
                .param("notions", notions.toArray(String[]::new)).param("hint", guide.hint()).param("method", guide.method())
                .param("solution", guide.solution()).param("mistakes", guide.mistakes())
                .param("origin", guide.equals(Exercise.Guide.NONE) ? null : origin.name())
                .param("id", id).param("owner", ownerId).update();
    }

    /** Sans effet si l'exercice a déjà une correction, ou si la personne l'a refusée. */
    boolean correct(UUID ownerId, UUID id, Source correction) {
        return jdbc.sql("""
                insert into exercise_correction (exercise_id, owner_id, document_id, title, section, page_start, page_end, excerpt)
                select e.id, e.owner_id, :document, :title, :section, :start, :end, :excerpt from exercise e
                where e.id = :id and e.owner_id = :owner and not e.correction_refused
                on conflict (exercise_id) do nothing
                """).param("id", id).param("owner", ownerId).param("document", correction.documentId())
                .param("title", correction.title()).param("section", correction.section())
                .param("start", correction.pageStart()).param("end", correction.pageEnd())
                .param("excerpt", correction.excerpt()).update() == 1;
    }

    /** La correction retrouvée n'est pas la bonne. */
    void refuseCorrection(UUID ownerId, UUID id) {
        jdbc.sql("delete from exercise_correction where exercise_id = ? and owner_id = ?").params(id, ownerId).update();
        jdbc.sql("update exercise set correction_refused = true where id = ? and owner_id = ?").params(id, ownerId).update();
    }

    void discard(UUID ownerId, UUID id, boolean discarded) {
        get(ownerId, id);
        jdbc.sql("update exercise set discarded = ? where id = ? and owner_id = ?").params(discarded, id, ownerId).update();
    }

    void delete(UUID ownerId, UUID id) {
        get(ownerId, id);
        resources.delete(ownerId, id);
    }

    // --- Essais

    /** L'essai en cours d'abord, même commencé avant un essai fini sur le téléphone, puis du plus récent au plus ancien. */
    @Transactional(readOnly = true)
    List<ExerciseAttempt> attempts(UUID ownerId, UUID exerciseId) {
        return jdbc.sql("select * from exercise_attempt where exercise_id = ? and owner_id = ? order by finished_at is not null, started_at desc, finished_at desc")
                .params(exerciseId, ownerId).query(this::attempt).list();
    }

    /** Dernier essai de chaque exercice du cours. */
    @Transactional(readOnly = true)
    List<LastAttempt> lastAttempts(UUID ownerId, UUID courseId) {
        return jdbc.sql("""
                select distinct on (a.exercise_id) a.exercise_id, a.result, coalesce(a.finished_at, a.started_at) as at
                from exercise_attempt a join learning_resource r on r.id = a.exercise_id
                where a.owner_id = ? and r.course_id = ? order by a.exercise_id, a.finished_at is not null, a.started_at desc, a.finished_at desc
                """).params(ownerId, courseId).query((row, index) -> new LastAttempt(row.getObject("exercise_id", UUID.class),
                        result(row), instant(row, "at"))).list();
    }

    /** @param result nul si l'essai est en cours */
    record LastAttempt(UUID exerciseId, ExerciseResult result, Instant at) {
    }

    /** Essai en cours, commencé au besoin. */
    ExerciseAttempt open(UUID ownerId, UUID exerciseId) {
        // Verrouille l'exercice : deux envois simultanés ne commencent pas deux essais.
        jdbc.sql("select id from exercise where id = ? and owner_id = ? for update").params(exerciseId, ownerId)
                .query(UUID.class).optional()
                .orElseThrow(() -> new NotFoundException("Cet exercice n'existe pas ou a été supprimé."));
        return current(ownerId, exerciseId).orElseGet(() -> {
            jdbc.sql("insert into exercise_attempt (id, owner_id, exercise_id, started_at) values (?, ?, ?, clock_timestamp())")
                    .params(UUID.randomUUID(), ownerId, exerciseId).update();
            return current(ownerId, exerciseId).orElseThrow();
        });
    }

    @Transactional(readOnly = true)
    Optional<ExerciseAttempt> current(UUID ownerId, UUID exerciseId) {
        return jdbc.sql("select * from exercise_attempt where exercise_id = ? and owner_id = ? and finished_at is null")
                .params(exerciseId, ownerId).query(this::attempt).optional();
    }

    void answer(UUID ownerId, UUID exerciseId, String answer) {
        ExerciseAttempt attempt = open(ownerId, exerciseId);
        if (attempt.revealedAt() != null) {
            throw new InvalidRequestException("La correction est affichée : ta réponse ne change plus.");
        }
        jdbc.sql("update exercise_attempt set answer = ? where id = ? and owner_id = ?")
                .params(answer, attempt.id(), ownerId).update();
    }

    void seeHint(UUID ownerId, UUID exerciseId) {
        jdbc.sql("update exercise_attempt set hint_seen = true where id = ? and owner_id = ?")
                .params(open(ownerId, exerciseId).id(), ownerId).update();
    }

    void reveal(UUID ownerId, UUID exerciseId) {
        jdbc.sql("update exercise_attempt set revealed_at = coalesce(revealed_at, clock_timestamp()) where id = ? and owner_id = ?")
                .params(open(ownerId, exerciseId).id(), ownerId).update();
    }

    void finish(UUID ownerId, UUID exerciseId, ExerciseResult result) {
        int updated = jdbc.sql("""
                update exercise_attempt set result = ?, finished_at = clock_timestamp()
                where exercise_id = ? and owner_id = ? and finished_at is null and revealed_at is not null
                """).params(result.name(), exerciseId, ownerId).update();
        if (updated == 0) {
            throw new InvalidRequestException("Compare d'abord ta réponse avec la correction.");
        }
    }

    /** L'avis porte sur cette réponse : il est perdu si elle a changé ou si l'essai a disparu. */
    boolean review(UUID ownerId, UUID attemptId, String answer, ExerciseAttempt.Review review) {
        return jdbc.sql("update exercise_attempt set review = ?::jsonb where id = ? and owner_id = ? and answer = ?")
                .params(json.writeValueAsString(review), attemptId, ownerId, answer).update() == 1;
    }

    private ExerciseAttempt attempt(ResultSet row, int index) throws SQLException {
        String review = row.getString("review");
        return new ExerciseAttempt(row.getObject("id", UUID.class), row.getString("answer"), row.getBoolean("hint_seen"),
                review == null ? null : json.readValue(review, ExerciseAttempt.Review.class), instant(row, "started_at"),
                instant(row, "revealed_at"), result(row), instant(row, "finished_at"));
    }

    private static Exercise exercise(ResultSet row, int index) throws SQLException {
        String difficulty = row.getString("difficulty");
        String guideOrigin = row.getString("guide_origin");
        String correction = row.getString("c_title");
        return new Exercise(row.getObject("id", UUID.class), row.getObject("course_id", UUID.class), row.getString("title"),
                row.getString("statement"), difficulty == null ? null : Difficulty.valueOf(difficulty),
                List.of((String[]) row.getArray("notions").getArray()),
                new Exercise.Guide(row.getString("hint"), row.getString("method"), row.getString("solution"),
                        row.getString("mistakes")),
                guideOrigin == null ? null : Origin.valueOf(guideOrigin),
                correction == null ? null : new Source(row.getObject("c_document_id", UUID.class), correction,
                        row.getString("c_section"), row.getInt("c_page_start"), row.getInt("c_page_end"),
                        row.getString("c_excerpt")),
                Origin.valueOf(row.getString("origin")), row.getBoolean("edited"), ResourceStore.source(row),
                row.getBoolean("discarded"));
    }

    private static ExerciseResult result(ResultSet row) throws SQLException {
        String result = row.getString("result");
        return result == null ? null : ExerciseResult.valueOf(result);
    }

    private static Instant instant(ResultSet row, String column) throws SQLException {
        OffsetDateTime time = row.getObject(column, OffsetDateTime.class);
        return time == null ? null : time.toInstant();
    }
}
