package fr.studyhub.resource;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.UUID;

import fr.studyhub.shared.NotFoundException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Cours, origine et source des contenus pour réviser. Le propriétaire est un paramètre : un modèle rédige hors requête. */
@Repository
@Transactional
public class ResourceStore {

    /** Colonnes à lire avec {@link #source}, une fois {@code resource_source} jointe sous le nom {@code s}. */
    public static final String SOURCE_COLUMNS = """
            s.document_id as source_document_id, s.title as source_title, s.section as source_section,
            s.page_start as source_page_start, s.page_end as source_page_end, s.excerpt as source_excerpt
            """;

    private final JdbcClient jdbc;

    ResourceStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** {@code source} est nulle pour un contenu écrit à la main. */
    public UUID insert(UUID ownerId, UUID courseId, Origin origin, Source source) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                insert into learning_resource (id, owner_id, course_id, origin, created_at)
                values (:id, :owner, :course, :origin, clock_timestamp())
                """).param("id", id).param("owner", ownerId).param("course", courseId).param("origin", origin.name())
                .update();
        if (source != null) {
            // Le document a pu être supprimé pendant la rédaction : son extrait suffit.
            jdbc.sql("""
                    insert into resource_source (resource_id, owner_id, document_id, title, section, page_start, page_end, excerpt)
                    values (:id, :owner, (select id from document where id = :document and owner_id = :owner),
                            :title, :section, :start, :end, :excerpt)
                    """).param("id", id).param("owner", ownerId).param("document", source.documentId())
                    .param("title", source.title()).param("section", source.section()).param("start", source.pageStart())
                    .param("end", source.pageEnd()).param("excerpt", source.excerpt()).update();
        }
        return id;
    }

    public void markEdited(UUID ownerId, UUID id) {
        jdbc.sql("update learning_resource set edited = true where id = ? and owner_id = ?").params(id, ownerId).update();
    }

    /** Supprime aussi le contenu lui-même. */
    public void delete(UUID ownerId, UUID id) {
        if (jdbc.sql("delete from learning_resource where id = ? and owner_id = ?").params(id, ownerId).update() == 0) {
            throw new NotFoundException("Ce contenu n'existe pas ou a été supprimé.");
        }
    }

    /** Nulle si le contenu n'a pas de source. */
    public static Source source(ResultSet row) throws SQLException {
        String title = row.getString("source_title");
        return title == null ? null : new Source(row.getObject("source_document_id", UUID.class), title,
                row.getString("source_section"), row.getInt("source_page_start"), row.getInt("source_page_end"),
                row.getString("source_excerpt"));
    }
}
