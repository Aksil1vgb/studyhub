package fr.studyhub.notification;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Annonces de ce qui s'est fini en arrière-plan. À appeler hors transaction, une fois le travail enregistré : une annonce
 * impossible, par exemple si le cours vient d'être supprimé, ne fait jamais échouer ce travail.
 */
@Component
public class Notifications {

    /** @param courseTitle nul si l'annonce ne parle pas d'un cours */
    record View(UUID id, Notice.Kind kind, boolean failed, String title, String detail, String link, String courseTitle,
            Instant createdAt, boolean read) {
    }

    private static final Logger log = LoggerFactory.getLogger(Notifications.class);
    private static final int SHOWN = 50;
    private static final int TITLE_LENGTH = 200;

    private final JdbcClient jdbc;

    Notifications(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Annonce à voir. Un même échec qui se répète, déjà vu, ne se signale pas à nouveau. */
    public void add(Notice notice) {
        save(notice, """
                failed = excluded.failed, title = excluded.title, detail = excluded.detail, link = excluded.link,
                course_id = excluded.course_id, created_at = excluded.created_at,
                read_at = case when n.failed and excluded.failed and n.title = excluded.title and n.detail = excluded.detail
                               then n.read_at end
                """);
    }

    /** Rien de neuf, sauf l'heure : une annonce pas encore vue garde ce qu'elle dit, une annonce vue le reste. */
    public void refresh(Notice notice) {
        save(notice, """
                failed = excluded.failed, title = excluded.title, created_at = excluded.created_at,
                detail = case when n.read_at is null and not n.failed then n.detail else excluded.detail end
                """);
    }

    private void save(Notice notice, String changes) {
        try {
            jdbc.sql("""
                    insert into notification as n (id, owner_id, topic, kind, failed, title, detail, link, course_id, created_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp())
                    on conflict (owner_id, topic) do update set\s""" + changes)
                    .params(UUID.randomUUID(), notice.ownerId(), notice.topic(), notice.kind().name(), notice.failed(),
                            notice.title().substring(0, Math.min(TITLE_LENGTH, notice.title().length())), notice.detail(),
                            notice.link(), notice.courseId()).update();
            jdbc.sql("delete from notification where owner_id = ? and created_at < now() - interval '30 days'")
                    .param(notice.ownerId()).update();
        } catch (DataAccessException e) {
            log.warn("Notification non enregistrée : {}", notice.topic(), e);
        }
    }

    List<View> list(UUID ownerId) {
        return jdbc.sql("""
                select n.id, n.kind, n.failed, n.title, n.detail, n.link, c.title as course_title, n.created_at,
                       n.read_at is not null as read
                from notification n left join course c on c.id = n.course_id
                where n.owner_id = ? order by n.created_at desc, n.id limit ?
                """).params(ownerId, SHOWN).query(View.class).list();
    }

    /** Seulement jusqu'à la plus récente que la personne a sous les yeux : une autre a pu arriver depuis. */
    void read(UUID ownerId, Instant until) {
        jdbc.sql("update notification set read_at = now() where owner_id = ? and read_at is null and created_at <= ?")
                .params(ownerId, java.sql.Timestamp.from(until)).update();
    }

    void clear(UUID ownerId, Instant until) {
        jdbc.sql("delete from notification where owner_id = ? and created_at <= ?")
                .params(ownerId, java.sql.Timestamp.from(until)).update();
    }
}
