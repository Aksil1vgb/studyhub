package fr.studyhub.resource;

import java.util.UUID;

/**
 * Passage exact dont vient un contenu.
 *
 * @param documentId nul si le document a été supprimé
 * @param title      titre du document
 * @param section    chapitre et sous-chapitres, vide si le document n'a pas de plan
 */
public record Source(UUID documentId, String title, String section, int pageStart, int pageEnd, String excerpt) {

    /** Même passage, une fois son document supprimé. */
    public Source unlinked() {
        return new Source(null, title, section, pageStart, pageEnd, excerpt);
    }
}
