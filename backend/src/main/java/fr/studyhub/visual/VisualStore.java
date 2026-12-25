package fr.studyhub.visual;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.ResourceStore;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.NotFoundException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.json.JsonMapper;

/** Le propriétaire est toujours un paramètre : un modèle propose des visuels hors de toute requête. */
@Repository
@Transactional
class VisualStore {

    private static final String VISUALS = "select v.*, r.course_id, r.origin, r.edited, " + ResourceStore.SOURCE_COLUMNS + """
            from visual v join learning_resource r on r.id = v.id
            left join resource_source s on s.resource_id = v.id
            """;

    private final JdbcClient jdbc;
    private final ResourceStore resources;
    private final JsonMapper json;

    VisualStore(JdbcClient jdbc, ResourceStore resources, JsonMapper json) {
        this.jdbc = jdbc;
        this.resources = resources;
        this.json = json;
    }

    /** Visuels écartés compris. */
    @Transactional(readOnly = true)
    List<Visual> list(UUID ownerId, UUID courseId) {
        return jdbc.sql(VISUALS + " where v.owner_id = ? and r.course_id = ? order by r.created_at, v.id")
                .params(ownerId, courseId).query(this::visual).list();
    }

    @Transactional(readOnly = true)
    Visual get(UUID ownerId, UUID id) {
        return jdbc.sql(VISUALS + " where v.owner_id = ? and v.id = ?").params(ownerId, id).query(this::visual).optional()
                .orElseThrow(() -> new NotFoundException("Ce visuel n'existe pas ou a été supprimé."));
    }

    UUID insert(UUID ownerId, UUID courseId, Origin origin, Source source, String title, String note, VisualConfig config) {
        UUID id = resources.insert(ownerId, courseId, origin, source);
        jdbc.sql("insert into visual (id, owner_id, title, note, config) values (?, ?, ?, ?, ?::jsonb)")
                .params(id, ownerId, title, note, written(config)).update();
        return id;
    }

    void update(UUID ownerId, Visual old, String title, String note, VisualConfig config) {
        jdbc.sql("update visual set title = ?, note = ?, config = ?::jsonb where id = ? and owner_id = ?")
                .params(title, note, written(config), old.id(), ownerId).update();
        if (!title.equals(old.title()) || !note.equals(old.note()) || !config.equals(old.config())) {
            resources.markEdited(ownerId, old.id());
        }
    }

    void discard(UUID ownerId, UUID id, boolean discarded) {
        get(ownerId, id);
        jdbc.sql("update visual set discarded = ? where id = ? and owner_id = ?").params(discarded, id, ownerId).update();
    }

    void delete(UUID ownerId, UUID id) {
        get(ownerId, id);
        resources.delete(ownerId, id);
    }

    private String written(VisualConfig config) {
        return json.writerFor(VisualConfig.class).writeValueAsString(config);
    }

    private Visual visual(ResultSet row, int index) throws SQLException {
        return new Visual(row.getObject("id", UUID.class), row.getObject("course_id", UUID.class), row.getString("title"),
                row.getString("note"), json.readValue(row.getString("config"), VisualConfig.class),
                Origin.valueOf(row.getString("origin")), row.getBoolean("edited"), ResourceStore.source(row),
                row.getBoolean("discarded"));
    }
}
