package fr.studyhub.course;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "course")
class Course {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(updatable = false)
    private UUID ownerId;

    @Column(updatable = false)
    private UUID subjectId;

    /** Nul pour un cours sans chapitre. */
    private UUID chapterId;

    private String title;
    private String description;
    private int position;

    @Column(updatable = false)
    private Instant createdAt;

    private Instant updatedAt;

    protected Course() {
    }

    Course(UUID ownerId, UUID subjectId) {
        this.ownerId = ownerId;
        this.subjectId = subjectId;
        this.createdAt = Instant.now();
        this.updatedAt = createdAt;
    }

    void describe(String title, String description) {
        this.title = title.strip();
        this.description = description == null ? "" : description.strip();
        this.updatedAt = Instant.now();
    }

    void place(UUID chapterId, int position) {
        this.chapterId = chapterId;
        this.position = position;
    }

    UUID getId() {
        return id;
    }

    UUID getSubjectId() {
        return subjectId;
    }

    UUID getChapterId() {
        return chapterId;
    }

    String getTitle() {
        return title;
    }

    String getDescription() {
        return description;
    }
}
