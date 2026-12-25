package fr.studyhub.assistant;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import fr.studyhub.ai.AiRouter;

/**
 * {@code model}, {@code cloud} et {@code durationMs} sont nuls pour une question, et pour une réponse écrite par
 * StudyHub sans appeler de modèle.
 *
 * @param route       raison du choix fait par le mode automatique, sinon nul
 * @param aboutCourse un cours figurait dans la demande : son autorisation vaut pour cet échange
 */
record MessageView(UUID id, Role role, String content, Status status, String model, Boolean cloud, Provider provider,
        AiRouter.Reason route, Long durationMs, Instant createdAt, Origin origin, boolean aboutCourse,
        List<SourceView> sources) {

    /** Fournisseur qui a reçu cet échange. Son nom reste même s'il a été supprimé des réglages. */
    record Provider(UUID id, String name) {
    }

    static MessageView question(String text) {
        return new MessageView(UUID.randomUUID(), Role.USER, text, Status.COMPLETE, null, null, null, null, null, null,
                Origin.GENERAL, false, List.of());
    }

    enum Role {
        USER, ASSISTANT
    }

    enum Status {
        COMPLETE, INTERRUPTED, TRUNCATED
    }

    enum Origin {
        /** Rédigée avec les passages de {@code sources}. */
        DOCUMENTS,
        /** Rédigée avec les seules connaissances du modèle. */
        GENERAL,
        /** La réponse n'est pas dans les documents. */
        NOT_FOUND
    }
}
