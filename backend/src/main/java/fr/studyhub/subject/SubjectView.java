package fr.studyhub.subject;

import java.util.UUID;

public record SubjectView(UUID id, String name, String description, String color, String icon,
        boolean archived, long courseCount) {
}
