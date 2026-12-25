package fr.studyhub.assistant;

import java.util.UUID;

/**
 * Passage fourni au modèle pour une réponse.
 *
 * @param number     numéro cité dans la réponse : 2 pour [S2]
 * @param cited      vrai si la réponse y renvoie
 * @param documentId nul si le document a été supprimé depuis
 * @param section    chapitre et sous-chapitres, vide si le document n'a pas de plan
 */
record SourceView(int number, boolean cited, UUID documentId, String title, String section, int pageStart, int pageEnd,
        String excerpt) {
}
