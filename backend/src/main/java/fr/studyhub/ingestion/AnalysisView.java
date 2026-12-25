package fr.studyhub.ingestion;

import java.time.Instant;
import java.util.UUID;

/**
 * État de l'analyse d'un document.
 *
 * @param step       étape en cours, nulle hors analyse
 * @param error      cause d'un échec, à afficher telle quelle
 * @param pageCount  pages lues, 0 avant la fin de l'analyse
 * @param ocrPages   pages dont le texte a été lu sur une image
 * @param emptyPages pages sans aucun texte
 */
record AnalysisView(UUID documentId, UUID courseId, AnalysisState state, AnalysisStep step, int done, int total,
        String error, int pageCount, int ocrPages, int emptyPages, Instant validatedAt) {
}
