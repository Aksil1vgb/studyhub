package fr.studyhub.document;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "document")
class Document {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(updatable = false)
    private UUID ownerId;

    private UUID courseId;
    private String title;

    @Enumerated(EnumType.STRING)
    private DocumentRole role;

    @Column(updatable = false)
    private Instant createdAt;

    private Instant updatedAt;

    protected Document() {
    }

    Document(UUID ownerId, UUID courseId, String title, DocumentRole role) {
        this.ownerId = ownerId;
        this.createdAt = Instant.now();
        describe(courseId, title, role);
    }

    void describe(UUID courseId, String title, DocumentRole role) {
        this.courseId = courseId;
        this.title = title.strip();
        this.role = role;
        this.updatedAt = Instant.now();
    }

    UUID getId() {
        return id;
    }

    UUID getCourseId() {
        return courseId;
    }

    String getTitle() {
        return title;
    }

    DocumentRole getRole() {
        return role;
    }

    Instant getCreatedAt() {
        return createdAt;
    }
}
