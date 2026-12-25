package fr.studyhub.document;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Dernière lecture de chaque document. */
@Repository
class ReadingLog {

    record Reading(UUID documentId, int lastPage, Instant openedAt) {
    }

    private final JdbcClient jdbc;

    ReadingLog(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    void record(UUID ownerId, UUID documentId, int page) {
        jdbc.sql("""
                insert into document_reading (document_id, owner_id, last_page, opened_at)
                values (:document, :owner, :page, now())
                on conflict (document_id) do update set last_page = excluded.last_page, opened_at = excluded.opened_at
                """)
                .param("document", documentId).param("owner", ownerId).param("page", page).update();
    }

    Map<UUID, Reading> of(UUID ownerId, Collection<UUID> documentIds) {
        if (documentIds.isEmpty()) {
            return Map.of();
        }
        return jdbc.sql("""
                select document_id, last_page, opened_at from document_reading
                where owner_id = :owner and document_id in (:ids)
                """)
                .param("owner", ownerId).param("ids", documentIds)
                .query((rs, row) -> new Reading(rs.getObject(1, UUID.class), rs.getInt(2), rs.getTimestamp(3).toInstant()))
                .stream().collect(Collectors.toMap(Reading::documentId, Function.identity()));
    }

    /** Du plus récemment ouvert au plus ancien. */
    List<UUID> recent(UUID ownerId, int limit) {
        return jdbc.sql("""
                select document_id from document_reading where owner_id = :owner order by opened_at desc limit :limit
                """)
                .param("owner", ownerId).param("limit", limit).query(UUID.class).list();
    }
}
