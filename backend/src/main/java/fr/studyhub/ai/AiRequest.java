package fr.studyhub.ai;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * Demande à un modèle.
 *
 * @param courseIds tous les cours dont une information figure dans la demande, historique compris
 * @param messages  du plus ancien au plus récent, le dernier étant la question
 * @param format    schéma JSON que la réponse doit suivre, ou nul pour un texte libre. Modèle local seulement
 * @param cloud     modèle en ligne, ou nul pour rester sur l'ordinateur
 */
public record AiRequest(UUID ownerId, AiTask task, String model, boolean thinking, Set<UUID> courseIds,
        String system, List<Message> messages, Map<String, Object> format, CloudModel cloud) {

    public record Message(boolean fromUser, String text) {
    }

    public AiRequest(UUID ownerId, AiTask task, String model, boolean thinking, Set<UUID> courseIds, String system,
            List<Message> messages) {
        this(ownerId, task, model, thinking, courseIds, system, messages, null, null);
    }

    public AiRequest(UUID ownerId, AiTask task, String model, boolean thinking, Set<UUID> courseIds, String system,
            List<Message> messages, Map<String, Object> format) {
        this(ownerId, task, model, thinking, courseIds, system, messages, format, null);
    }

    public static AiRequest online(UUID ownerId, AiTask task, CloudModel cloud, Set<UUID> courseIds, String system,
            List<Message> messages) {
        return new AiRequest(ownerId, task, cloud.name(), false, courseIds, system, messages, null, cloud);
    }

    public AiRequest {
        Objects.requireNonNull(ownerId);
        Objects.requireNonNull(task);
        Objects.requireNonNull(model);
        courseIds = Set.copyOf(courseIds);
        messages = List.copyOf(messages);
    }
}
