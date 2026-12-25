package fr.studyhub.course;

import java.time.Instant;
import java.util.UUID;

/** {@code version} est à renvoyer à l'enregistrement, pour détecter une modification concurrente. */
public record NoteView(UUID id, UUID courseId, String title, String content, int version, Instant updatedAt) {
}
