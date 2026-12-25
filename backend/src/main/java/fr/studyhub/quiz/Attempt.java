package fr.studyhub.quiz;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

/**
 * Une série de questions, telles qu'elles ont été posées.
 *
 * @param immediate correction après chaque réponse, sinon à la fin
 */
record Attempt(UUID id, UUID courseId, boolean immediate, Instant startedAt, Instant finishedAt, List<Item> items) {

    /**
     * @param questionId nul si la question a été supprimée depuis
     * @param chosen     rangs des choix cochés, ou nul sans réponse
     * @param correct    nul tant que la réponse n'est pas corrigée
     */
    record Item(int number, UUID questionId, AskedQuestion content, List<Integer> chosen, Boolean correct) {
    }

    /** @param answered réponses données, {@code right} : réponses justes, connues à la fin seulement */
    record Summary(UUID id, boolean immediate, Instant startedAt, Instant finishedAt, int total, int answered, int right) {
    }
}
