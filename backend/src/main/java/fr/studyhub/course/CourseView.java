package fr.studyhub.course;

import java.util.UUID;

/** {@code chapterId} est nul pour un cours sans chapitre. */
public record CourseView(UUID id, UUID subjectId, UUID chapterId, String title, String description) {
}
