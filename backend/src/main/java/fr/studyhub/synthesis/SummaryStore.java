package fr.studyhub.synthesis;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.ResourceStore;
import fr.studyhub.shared.NotFoundException;
import fr.studyhub.shared.Ordering;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@Transactional
class SummaryStore {

    private static final String POINTS = "select p.id, p.section, p.content, r.origin, r.edited, "
            + ResourceStore.SOURCE_COLUMNS + """
            from summary_point p join learning_resource r on r.id = p.id
            left join resource_source s on s.resource_id = p.id
            """;

    private final JdbcClient jdbc;
    private final ResourceStore resources;

    SummaryStore(JdbcClient jdbc, ResourceStore resources) {
        this.jdbc = jdbc;
        this.resources = resources;
    }

    /** Dans chaque rubrique, du premier au dernier. */
    @Transactional(readOnly = true)
    List<SummaryPoint> list(UUID ownerId, UUID courseId) {
        return jdbc.sql(POINTS + " where p.owner_id = :owner and r.course_id = :course order by p.position, p.id")
                .param("owner", ownerId).param("course", courseId).query((row, index) -> point(row)).list();
    }

    @Transactional(readOnly = true)
    SummaryPoint get(UUID ownerId, UUID id) {
        return jdbc.sql(POINTS + " where p.owner_id = :owner and p.id = :id").param("owner", ownerId).param("id", id)
                .query((row, index) -> point(row)).optional()
                .orElseThrow(() -> new NotFoundException("Ce point n'existe pas ou a été supprimé."));
    }

    private static SummaryPoint point(ResultSet row) throws SQLException {
        return new SummaryPoint(row.getObject("id", UUID.class), SummarySection.valueOf(row.getString("section")),
                row.getString("content"), Origin.valueOf(row.getString("origin")), row.getBoolean("edited"),
                ResourceStore.source(row));
    }

    /** Ajoute à la fin de sa rubrique. L'identifiant du point reçu est ignoré. */
    UUID add(UUID ownerId, UUID courseId, SummaryPoint point) {
        UUID id = resources.insert(ownerId, courseId, point.origin(), point.source());
        jdbc.sql("""
                insert into summary_point (id, owner_id, section, position, content)
                values (:id, :owner, :section, :position, :content)
                """).param("id", id).param("owner", ownerId).param("section", point.section().name())
                .param("position", end(ownerId, courseId)).param("content", point.content()).update();
        return id;
    }

    /** Remplace ce qui a été rédigé automatiquement. Les points écrits ou modifiés à la main restent. */
    void replaceGenerated(UUID ownerId, UUID courseId, List<SummaryPoint> points) {
        jdbc.sql("""
                delete from learning_resource r using summary_point p
                where p.id = r.id and r.owner_id = ? and r.course_id = ? and r.origin <> 'USER' and not r.edited
                """).params(ownerId, courseId).update();
        points.forEach(point -> add(ownerId, courseId, point));
    }

    void update(UUID ownerId, UUID courseId, SummaryPoint old, SummarySection section, String content) {
        jdbc.sql("update summary_point set section = :section, content = :content, position = case when section = :section "
                + "then position else :end end where id = :id and owner_id = :owner")
                .param("section", section.name()).param("content", content).param("end", end(ownerId, courseId))
                .param("id", old.id()).param("owner", ownerId).update();
        if (!content.equals(old.content())) {
            resources.markEdited(ownerId, old.id());
        }
    }

    void arrange(UUID ownerId, UUID courseId, SummarySection section, List<UUID> ids) {
        List<UUID> existing = list(ownerId, courseId).stream().filter(p -> p.section() == section)
                .map(SummaryPoint::id).toList();
        Ordering.requireSameElements(existing, ids);
        for (int i = 0; i < ids.size(); i++) {
            jdbc.sql("update summary_point set position = ? where id = ? and owner_id = ?")
                    .params(i, ids.get(i), ownerId).update();
        }
    }

    UUID courseOf(UUID ownerId, UUID id) {
        return jdbc.sql("select course_id from learning_resource where id = ? and owner_id = ?").params(id, ownerId)
                .query(UUID.class).single();
    }

    void delete(UUID ownerId, UUID id) {
        get(ownerId, id);
        resources.delete(ownerId, id);
    }

    private int end(UUID ownerId, UUID courseId) {
        return jdbc.sql("""
                select coalesce(max(p.position) + 1, 0) from summary_point p join learning_resource r on r.id = p.id
                where p.owner_id = ? and r.course_id = ?
                """).params(ownerId, courseId).query(Integer.class).single();
    }
}
