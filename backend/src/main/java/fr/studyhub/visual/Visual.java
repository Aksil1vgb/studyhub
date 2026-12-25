package fr.studyhub.visual;

import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

/**
 * Visuel d'un cours.
 *
 * @param note   ce qu'il faut observer, ou vide
 * @param source passage du cours qu'il illustre, nul s'il est créé à la main
 */
record Visual(UUID id, UUID courseId, String title, String note, VisualConfig config, Origin origin, boolean edited, Source source,
        boolean discarded) {
}
