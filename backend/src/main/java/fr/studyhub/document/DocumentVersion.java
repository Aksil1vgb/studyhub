package fr.studyhub.document;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Fichier d'un document. Il ne change jamais : un nouveau fichier sera une nouvelle version. */
@Entity
@Immutable
@Table(name = "document_version")
class DocumentVersion {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    private UUID ownerId;
    private UUID documentId;
    private int number;
    private String originalName;

    @Enumerated(EnumType.STRING)
    private DocumentFormat format;

    private long sizeBytes;

    @JdbcTypeCode(SqlTypes.CHAR)
    private String sha256;

    private Integer pageCount;
    private Instant createdAt;

    protected DocumentVersion() {
    }

    DocumentVersion(UUID ownerId, UUID documentId, int number, String originalName, DocumentFormat format,
            long sizeBytes, String sha256, Integer pageCount) {
        this.ownerId = ownerId;
        this.documentId = documentId;
        this.number = number;
        this.originalName = originalName;
        this.format = format;
        this.sizeBytes = sizeBytes;
        this.sha256 = sha256;
        this.pageCount = pageCount;
        this.createdAt = Instant.now();
    }

    UUID getId() {
        return id;
    }

    UUID getDocumentId() {
        return documentId;
    }

    String getOriginalName() {
        return originalName;
    }

    DocumentFormat getFormat() {
        return format;
    }

    long getSizeBytes() {
        return sizeBytes;
    }

    Integer getPageCount() {
        return pageCount;
    }
}
