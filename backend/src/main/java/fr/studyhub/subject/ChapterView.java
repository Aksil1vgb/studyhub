package fr.studyhub.subject;

import java.util.UUID;

public record ChapterView(UUID id, UUID subjectId, String title) {
}
