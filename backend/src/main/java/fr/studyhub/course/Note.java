package fr.studyhub.course;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

@Entity
@Table(name = "course_note")
class Note {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(updatable = false)
    private UUID ownerId;

    @Column(updatable = false)
    private UUID courseId;

    private String title = "";
    private String content = "";

    @Version
    private int version;

    @Column(updatable = false)
    private Instant createdAt;

    private Instant updatedAt;

    protected Note() {
    }

    Note(UUID ownerId, UUID courseId) {
        this.ownerId = ownerId;
        this.courseId = courseId;
        this.createdAt = Instant.now();
        this.updatedAt = createdAt;
    }

    void write(String title, String content) {
        this.title = title.strip();
        this.content = content;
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

    String getContent() {
        return content;
    }

    int getVersion() {
        return version;
    }

    Instant getUpdatedAt() {
        return updatedAt;
    }
}
