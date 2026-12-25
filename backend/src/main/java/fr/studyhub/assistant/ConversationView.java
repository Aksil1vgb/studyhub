package fr.studyhub.assistant;

import java.time.Instant;
import java.util.UUID;

/** {@code courseId} et {@code subjectId} ne sont jamais présents ensemble. {@code model} : dernier modèle utilisé. */
record ConversationView(UUID id, String title, UUID courseId, UUID subjectId, String model, Instant updatedAt) {
}
