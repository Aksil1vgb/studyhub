package fr.studyhub.activity;

import java.time.LocalDate;
import java.util.UUID;

/** Temps passé sur un cours pendant une journée. */
public record StudyTime(UUID courseId, LocalDate day, int seconds) {
}
