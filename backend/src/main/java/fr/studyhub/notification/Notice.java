package fr.studyhub.notification;

import java.util.UUID;

/**
 * Ce qu'il y a à annoncer.
 *
 * @param topic    ce dont elle parle : une nouvelle annonce remplace la précédente sur le même sujet
 * @param detail   précision, ou vide
 * @param link     page de l'interface à ouvrir
 * @param courseId cours concerné, dont le titre est affiché, ou nul
 */
public record Notice(UUID ownerId, String topic, Kind kind, boolean failed, String title, String detail, String link, UUID courseId) {

    /** Choisit l'icône. */
    public enum Kind {
        DOCUMENT, SUMMARY, FLASHCARDS, QUIZ, EXERCISES, VISUALS, ANSWER, MODELS, SYNC
    }

    /** Par exemple « 3 cartes ». Zéro est au singulier. */
    public static String count(int number, String singular, String plural) {
        return number + " " + (number < 2 ? singular : plural);
    }
}
