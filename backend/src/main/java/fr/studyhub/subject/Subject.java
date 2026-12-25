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
@Table(name = "subject")
class Subject {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(updatable = false)
    private UUID ownerId;

    private String name;
    private String description;
    private String color;
    private String icon;
    private int position;
    private Instant archivedAt;

    @Column(updatable = false)
    private Instant createdAt;

    private Instant updatedAt;

    protected Subject() {
    }

    Subject(UUID ownerId, int position) {
        this.ownerId = ownerId;
        this.position = position;
        this.createdAt = Instant.now();
        this.updatedAt = createdAt;
    }

    void describe(String name, String description, String color, String icon) {
        this.name = name.strip();
        this.description = description == null ? "" : description.strip();
        this.color = color;
        this.icon = icon;
        this.updatedAt = Instant.now();
    }

    void moveTo(int position) {
        this.position = position;
    }

    void archive() {
        if (archivedAt == null) {
            archivedAt = Instant.now();
        }
    }

    void restore(int position) {
        this.archivedAt = null;
        this.position = position;
    }

    UUID getId() {
        return id;
    }

    String getName() {
        return name;
    }

    String getDescription() {
        return description;
    }

    String getColor() {
        return color;
    }

    String getIcon() {
        return icon;
    }

    Instant getArchivedAt() {
        return archivedAt;
    }
}
