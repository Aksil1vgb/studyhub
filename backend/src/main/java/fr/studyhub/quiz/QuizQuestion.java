package fr.studyhub.quiz;

import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

/**
 * @param edited    modifiée à la main depuis sa création
 * @param source    nulle pour une question écrite à la main
 * @param discarded écartée : plus posée, et plus proposée par un modèle
 */
record QuizQuestion(UUID id, UUID courseId, Level level, String statement, List<Choice> choices, Origin origin,
        boolean edited, Source source, boolean discarded) {
}
