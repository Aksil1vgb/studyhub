package fr.studyhub.document;

import java.time.Instant;
import java.util.UUID;

/**
 * {@code pageCount} est nul si le format n'a pas de pages, ou si elles n'ont pas pu être comptées.
 * {@code lastPage} et {@code openedAt} sont nuls si le document n'a jamais été ouvert.
 */
public record DocumentView(UUID id, UUID courseId, String title, DocumentRole role, String originalName,
        DocumentFormat format, long sizeBytes, Integer pageCount, Instant createdAt,
        Integer lastPage, Instant openedAt) {
}
