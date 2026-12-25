package fr.studyhub.flashcard;

import java.time.LocalDate;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

/**
 * @param explanation aide ajoutée à la réponse, vide s'il n'y en a pas
 * @param edited      modifiée à la main depuis sa création
 * @param source      nulle pour une carte écrite à la main
 * @param dueOn       jour de la prochaine révision, nul si la carte n'a jamais été révisée
 * @param reviews     nombre de révisions
 */
record Flashcard(UUID id, UUID courseId, String question, String answer, String explanation, Status status, Origin origin,
        boolean edited, Source source, LocalDate dueOn, int reviews) {

    /** Une carte proposée par un modèle n'est révisée qu'une fois gardée. */
    enum Status {
        PROPOSED, KEPT, REJECTED
    }
}
