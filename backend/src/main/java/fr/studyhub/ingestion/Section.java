package fr.studyhub.ingestion;

/** Titre du plan. {@code level} : 1 pour un chapitre, jusqu'à 4. */
public record Section(int level, String title, int page) {
}
