package fr.studyhub.quiz;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** File des cours dont les questions sont à préparer. */
@Repository
@Transactional
class PreparationStore {

    enum State {
        WAITING, RUNNING, DONE, STOPPED, FAILED
    }

    record Job(UUID courseId, UUID ownerId, int attempts) {
    }

    /** @param found questions gardées depuis la demande, redémarrages compris */
    record Entry(UUID courseId, String title, State state, int found, int skipped, String message) {
    }

    private final JdbcClient jdbc;

    PreparationStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Ajoute ces cours à la fin, dans cet ordre. Un cours déjà en attente garde sa place. */
    void add(UUID ownerId, List<UUID> courseIds) {
        // Le bilan de la préparation précédente laisse la place à la nouvelle.
        if (!isPending(ownerId)) {
            clear(ownerId);
        }
        for (UUID courseId : courseIds) {
            jdbc.sql("""
                    insert into quiz_preparation (course_id, owner_id, position, state)
                    values (?, ?, (select coalesce(max(position), 0) + 1 from quiz_preparation), 'WAITING')
                    on conflict (course_id) do update set state = 'WAITING', position = excluded.position, attempts = 0,
                        skipped = 0, message = null, created_at = now()
                    where quiz_preparation.state not in ('WAITING', 'RUNNING')
                    """).params(courseId, ownerId).update();
        }
    }

    @Transactional(readOnly = true)
    List<Entry> list(UUID ownerId) {
        return jdbc.sql("""
                select p.course_id, c.title, p.state, p.skipped, p.message,
                       (select count(*)::int from quiz_question q join learning_resource r on r.id = q.id
                        where r.course_id = p.course_id and r.origin = 'AI' and r.created_at >= p.created_at) as found
                from quiz_preparation p join course c on c.id = p.course_id
                where p.owner_id = ? order by p.position
                """).param(ownerId)
                .query((row, index) -> new Entry(row.getObject("course_id", UUID.class), row.getString("title"),
                        State.valueOf(row.getString("state")), row.getInt("found"), row.getInt("skipped"),
                        row.getString("message"))).list();
    }

    @Transactional(readOnly = true)
    boolean isPending(UUID ownerId) {
        return jdbc.sql("select exists (select 1 from quiz_preparation where owner_id = ? and state in ('WAITING', 'RUNNING'))")
                .param(ownerId).query(Boolean.class).single();
    }

    void clear(UUID ownerId) {
        jdbc.sql("delete from quiz_preparation where owner_id = ?").param(ownerId).update();
    }

    /** Vide la file et rend le cours en cours de lecture, à arrêter. */
    Optional<UUID> stop(UUID ownerId) {
        jdbc.sql("delete from quiz_preparation where owner_id = ? and state = 'WAITING'").param(ownerId).update();
        return jdbc.sql("""
                update quiz_preparation set state = 'STOPPED', message = null where owner_id = ? and state = 'RUNNING'
                returning course_id
                """).param(ownerId).query(UUID.class).optional();
    }

    // --- Pour le fil qui prépare

    /** Après un redémarrage, le cours interrompu est à reprendre. Ce n'était pas un échec du modèle. */
    void recover() {
        jdbc.sql("update quiz_preparation set state = 'WAITING', attempts = greatest(attempts - 1, 0) where state = 'RUNNING'")
                .update();
    }

    Optional<Job> claim() {
        return jdbc.sql("""
                update quiz_preparation set state = 'RUNNING', attempts = attempts + 1
                where course_id = (select course_id from quiz_preparation where state = 'WAITING' order by position limit 1)
                returning course_id, owner_id, attempts
                """).query((row, index) -> new Job(row.getObject("course_id", UUID.class),
                row.getObject("owner_id", UUID.class), row.getInt("attempts"))).optional();
    }

    /** Faux si l'arrêt a été demandé, ou le cours supprimé. */
    @Transactional(readOnly = true)
    boolean isRunning(Job job) {
        return jdbc.sql("select exists (select 1 from quiz_preparation where course_id = ? and state = 'RUNNING')")
                .param(job.courseId()).query(Boolean.class).single();
    }

    void started(Job job) {
        jdbc.sql("update quiz_preparation set message = null where course_id = ? and state = 'RUNNING'")
                .param(job.courseId()).update();
    }

    /** {@code counted} : l'essai a commencé puis échoué. */
    void postpone(Job job, String message, boolean counted) {
        jdbc.sql("""
                update quiz_preparation set state = 'WAITING', message = ?, attempts = ?
                where course_id = ? and state = 'RUNNING'
                """).params(message, counted ? job.attempts() : job.attempts() - 1, job.courseId()).update();
    }

    /** Faux si l'arrêt a été demandé entre-temps, ou le cours supprimé. */
    boolean finish(Job job, State state, int skipped, String message) {
        return jdbc.sql("""
                update quiz_preparation set state = ?, skipped = ?, message = ? where course_id = ? and state = 'RUNNING'
                """).params(state.name(), skipped, message, job.courseId()).update() == 1;
    }
}
