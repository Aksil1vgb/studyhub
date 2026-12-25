package fr.studyhub.search;

import java.util.UUID;

/**
 * Passage d'un document validé.
 *
 * @param title   titre du document
 * @param section chapitre et sous-chapitres, vide si le document n'a pas de plan
 */
public record Passage(UUID documentId, UUID courseId, String title, String section, int pageStart, int pageEnd,
        String content) {
}
