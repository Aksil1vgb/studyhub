package fr.studyhub.search;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Le propriétaire est toujours un paramètre : l'indexation tourne hors de toute requête. */
@Repository
@Transactional
class IndexStore {

    record Job(UUID versionId, UUID ownerId, String title, int revision) {
    }

    /** {@code courseId} : cours du document. {@code documents} : documents que la recherche peut utiliser. */
    record CourseCount(UUID courseId, int documents) {
    }

    record Failure(UUID documentId, String error) {
    }

    /** Index absent, ou calculé avec un autre texte, un autre titre ou un autre modèle. */
    private static final String OUTDATED = """
            (i.version_id is null or i.revision <> a.revision or i.title <> d.title or i.model <> :model)
            """;

    private static final String DOCUMENTS = """
            from document d join document_version v on v.document_id = d.id
            join document_analysis a on a.version_id = v.id and a.state = 'VALIDATED'
            left join document_index i on i.version_id = v.id
            """;

    private final JdbcClient jdbc;

    IndexStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    Optional<Job> next(String model) {
        return jdbc.sql("select v.id as version_id, d.owner_id, d.title, a.revision " + DOCUMENTS + " where " + OUTDATED
                + " order by a.validated_at, v.id limit 1").param("model", model).query(Job.class).optional();
    }

    /** Remplace l'index, sauf si le document a changé ou disparu pendant le calcul. Il sera alors repris. */
    void replace(Job job, String model, List<Chunker.Chunk> chunks, List<float[]> vectors) {
        if (!begin(job, model, null)) {
            return;
        }
        for (int i = 0; i < chunks.size(); i++) {
            Chunker.Chunk chunk = chunks.get(i);
            jdbc.sql("""
                    insert into chunk (id, owner_id, version_id, ordinal, page_start, page_end, title, section, content, embedding)
                    values (:id, :owner, :version, :ordinal, :start, :end, :title, :section, :content, :embedding::vector)
                    """).param("id", UUID.randomUUID()).param("owner", job.ownerId()).param("version", job.versionId())
                    .param("ordinal", i).param("start", chunk.pageStart()).param("end", chunk.pageEnd())
                    .param("title", job.title()).param("section", chunk.section()).param("content", chunk.content())
                    .param("embedding", literal(vectors.get(i))).update();
        }
    }

    void fail(Job job, String model, String error) {
        begin(job, model, error);
    }

    private boolean begin(Job job, String model, String error) {
        boolean current = jdbc.sql("""
                select 1 from document_analysis where version_id = ? and revision = ? and state = 'VALIDATED' for update
                """).params(job.versionId(), job.revision()).query(Integer.class).optional().isPresent();
        if (current) {
            jdbc.sql("delete from document_index where version_id = ?").param(job.versionId()).update();
            jdbc.sql("""
                    insert into document_index (version_id, owner_id, revision, title, model, error, indexed_at)
                    values (:version, :owner, :revision, :title, :model, :error, now())
                    """).param("version", job.versionId()).param("owner", job.ownerId()).param("revision", job.revision())
                    .param("title", job.title()).param("model", model).param("error", error).update();
        }
        return current;
    }

    /** Un nouveau démarrage retente les documents en échec. */
    void forgetFailures() {
        jdbc.sql("delete from document_index where error is not null").update();
    }

    @Transactional(readOnly = true)
    int waiting(UUID ownerId, String model) {
        return jdbc.sql("select count(*) " + DOCUMENTS + " where d.owner_id = :owner and " + OUTDATED)
                .param("owner", ownerId).param("model", model).query(Integer.class).single();
    }

    @Transactional(readOnly = true)
    List<CourseCount> searchable(UUID ownerId, String model) {
        return jdbc.sql("select d.course_id, count(*)::int as documents " + DOCUMENTS + " where d.owner_id = :owner and not "
                + OUTDATED + " and exists (select 1 from chunk c where c.version_id = v.id) group by d.course_id")
                .param("owner", ownerId).param("model", model).query(CourseCount.class).list();
    }

    @Transactional(readOnly = true)
    List<Failure> failures(UUID ownerId, String model) {
        return jdbc.sql("select d.id as document_id, i.error " + DOCUMENTS + " where d.owner_id = :owner and not "
                + OUTDATED + " and i.error is not null").param("owner", ownerId).param("model", model)
                .query(Failure.class).list();
    }

    /** Écriture d'un vecteur comprise par pgvector. */
    static String literal(float[] vector) {
        return Arrays.toString(vector);
    }
}
