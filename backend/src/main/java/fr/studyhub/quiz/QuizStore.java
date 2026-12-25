package fr.studyhub.quiz;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Collection;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.ResourceStore;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.NotFoundException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** Questions. Le propriétaire est toujours un paramètre : un modèle en propose hors de toute requête. */
@Repository
@Transactional
class QuizStore {

    /** @param mistakes à ne poser que si la dernière réponse était fausse ; {@code attempt} : série à reprendre, ou nul */
    record Selection(Collection<Level> levels, int count, boolean mistakes, UUID attempt) {
    }

    private static final String QUESTIONS = "select q.*, r.course_id, r.origin, r.edited, " + ResourceStore.SOURCE_COLUMNS + """
            from quiz_question q join learning_resource r on r.id = q.id
            left join resource_source s on s.resource_id = q.id
            """;

    /** Dernière réponse corrigée à une question. */
    private static final String LAST = """
             left join lateral (select a.correct, a.answered_at from quiz_answer a
                                where a.question_id = q.id and a.correct is not null
                                order by a.answered_at desc limit 1) last on true
            """;

    private final JdbcClient jdbc;
    private final ResourceStore resources;
    private final JsonMapper json;

    QuizStore(JdbcClient jdbc, ResourceStore resources, JsonMapper json) {
        this.jdbc = jdbc;
        this.resources = resources;
        this.json = json;
    }

    /** Questions écartées comprises. */
    @Transactional(readOnly = true)
    List<QuizQuestion> list(UUID ownerId, UUID courseId) {
        return jdbc.sql(QUESTIONS + " where q.owner_id = ? and r.course_id = ? order by r.created_at, q.id")
                .params(ownerId, courseId).query(this::question).list();
    }

    @Transactional(readOnly = true)
    QuizQuestion get(UUID ownerId, UUID id) {
        return jdbc.sql(QUESTIONS + " where q.owner_id = ? and q.id = ?").params(ownerId, id).query(this::question)
                .optional().orElseThrow(() -> new NotFoundException("Cette question n'existe pas ou a été supprimée."));
    }

    UUID insert(UUID ownerId, UUID courseId, Origin origin, Source source, Level level, String statement,
            List<Choice> choices) {
        UUID id = resources.insert(ownerId, courseId, origin, source);
        jdbc.sql("insert into quiz_question (id, owner_id, level, statement, choices) values (?, ?, ?, ?, ?::jsonb)")
                .params(id, ownerId, level.name(), statement, json.writeValueAsString(choices)).update();
        return id;
    }

    void update(UUID ownerId, QuizQuestion old, Level level, String statement, List<Choice> choices) {
        jdbc.sql("update quiz_question set level = ?, statement = ?, choices = ?::jsonb where id = ? and owner_id = ?")
                .params(level.name(), statement, json.writeValueAsString(choices), old.id(), ownerId).update();
        if (level != old.level() || !statement.equals(old.statement()) || !choices.equals(old.choices())) {
            resources.markEdited(ownerId, old.id());
        }
    }

    void discard(UUID ownerId, UUID id, boolean discarded) {
        get(ownerId, id);
        jdbc.sql("update quiz_question set discarded = ? where id = ? and owner_id = ?").params(discarded, id, ownerId)
                .update();
    }

    void delete(UUID ownerId, UUID id) {
        get(ownerId, id);
        resources.delete(ownerId, id);
    }

    /** Nombre de questions qui peuvent être posées, par niveau. */
    @Transactional(readOnly = true)
    Map<Level, Integer> counts(UUID ownerId, UUID courseId) {
        Map<Level, Integer> counts = new EnumMap<>(Level.class);
        for (Level level : Level.values()) {
            counts.put(level, 0);
        }
        jdbc.sql("""
                select q.level, count(*)::int as questions from quiz_question q join learning_resource r on r.id = q.id
                where q.owner_id = ? and r.course_id = ? and not q.discarded group by q.level
                """).params(ownerId, courseId)
                .query(row -> { counts.put(Level.valueOf(row.getString("level")), row.getInt("questions")); });
        return counts;
    }

    /** Même compte pour tous les cours. Un cours sans question est absent. */
    @Transactional(readOnly = true)
    Map<UUID, Map<Level, Integer>> counts(UUID ownerId) {
        Map<UUID, Map<Level, Integer>> counts = new HashMap<>();
        jdbc.sql("""
                select r.course_id, q.level, count(*)::int as questions
                from quiz_question q join learning_resource r on r.id = q.id
                where q.owner_id = ? and not q.discarded group by r.course_id, q.level
                """).param(ownerId).query(row -> {
                    counts.computeIfAbsent(row.getObject("course_id", UUID.class), id -> new EnumMap<>(Level.class))
                            .put(Level.valueOf(row.getString("level")), row.getInt("questions"));
                });
        return counts;
    }

    /** Questions dont la dernière réponse était fausse ou absente. */
    @Transactional(readOnly = true)
    int mistakes(UUID ownerId, UUID courseId) {
        return jdbc.sql("select count(*)::int from quiz_question q join learning_resource r on r.id = q.id" + LAST
                + " where q.owner_id = ? and r.course_id = ? and not q.discarded and last.correct = false")
                .params(ownerId, courseId).query(Integer.class).single();
    }

    /** Jamais posées d'abord, puis les plus anciennes. À égalité, au hasard. */
    @Transactional(readOnly = true)
    List<QuizQuestion> select(UUID ownerId, UUID courseId, Selection selection) {
        return jdbc.sql(QUESTIONS + LAST + """
                 where q.owner_id = :owner and r.course_id = :course and not q.discarded and q.level = any(:levels)
                   and (not :mistakes or last.correct = false)
                   and (:attempt::uuid is null or q.id in (
                        select question_id from quiz_answer where attempt_id = :attempt and owner_id = :owner))
                 order by last.answered_at nulls first, random() limit :count
                """).param("owner", ownerId).param("course", courseId)
                .param("levels", selection.levels().stream().map(Level::name).toArray(String[]::new))
                .param("mistakes", selection.mistakes()).param("attempt", selection.attempt())
                .param("count", selection.count()).query(this::question).list();
    }

    /** Pour un examen : celles de {@code last} en dernier, les jamais posées d'abord. */
    @Transactional(readOnly = true)
    List<QuizQuestion> draw(UUID ownerId, UUID courseId, Set<Level> levels, int count, Set<UUID> last) {
        return jdbc.sql(QUESTIONS + LAST + """
                 where q.owner_id = :owner and r.course_id = :course and not q.discarded and q.level = any(:levels)
                 order by q.id = any(:last), last.answered_at nulls first, random() limit :count
                """).param("owner", ownerId).param("course", courseId)
                .param("levels", levels.stream().map(Level::name).toArray(String[]::new))
                .param("last", last.toArray(UUID[]::new)).param("count", count).query(this::question).list();
    }

    private QuizQuestion question(ResultSet row, int index) throws SQLException {
        return new QuizQuestion(row.getObject("id", UUID.class), row.getObject("course_id", UUID.class),
                Level.valueOf(row.getString("level")), row.getString("statement"),
                json.readValue(row.getString("choices"), new TypeReference<List<Choice>>() { }),
                Origin.valueOf(row.getString("origin")), row.getBoolean("edited"), ResourceStore.source(row),
                row.getBoolean("discarded"));
    }
}
