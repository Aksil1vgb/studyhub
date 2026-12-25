package fr.studyhub.subject;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "chapter")
class Chapter {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(updatable = false)
    private UUID ownerId;

    @Column(updatable = false)
    private UUID subjectId;

    private String title;
    private int position;

    @Column(updatable = false)
    private Instant createdAt;

    private Instant updatedAt;

    protected Chapter() {
    }

    Chapter(UUID ownerId, UUID subjectId, String title, int position) {
        this.ownerId = ownerId;
        this.subjectId = subjectId;
        this.title = title.strip();
        this.position = position;
        this.createdAt = Instant.now();
        this.updatedAt = createdAt;
    }

    void rename(String title) {
        this.title = title.strip();
        this.updatedAt = Instant.now();
    }

    void moveTo(int position) {
        this.position = position;
    }

    UUID getId() {
        return id;
    }

    UUID getSubjectId() {
        return subjectId;
    }

    String getTitle() {
        return title;
    }
}
