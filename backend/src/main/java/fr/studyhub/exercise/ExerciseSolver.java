package fr.studyhub.exercise;

import static fr.studyhub.ai.JsonFormat.BOOLEAN;
import static fr.studyhub.ai.JsonFormat.TEXT;
import static fr.studyhub.ai.JsonFormat.array;
import static fr.studyhub.ai.JsonFormat.object;
import static fr.studyhub.ai.ModelText.harmless;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.ModelGateway;
import fr.studyhub.ai.StopSignal;
import fr.studyhub.ai.StructuredModel;
import fr.studyhub.search.DocumentSearch;
import fr.studyhub.search.Passage;
import fr.studyhub.shared.AiException;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Résout un exercice sans correction. Le modèle réfléchit et le résout deux fois séparément : la correction n'est gardée
 * que si les deux résultats sont les mêmes. Relire une seule solution ne suffit pas, un petit modèle approuve ses erreurs.
 */
@Component
class ExerciseSolver {

    enum Outcome {
        AGREED, DIFFERENT, INCOMPLETE,
        /** Réponse coupée ou illisible, ou arrêt demandé. */
        UNUSABLE
    }

    /** @param solution vide sauf si les deux résolutions sont d'accord */
    record Solved(Outcome outcome, String solution) {

        private static Solved without(Outcome outcome) {
            return new Solved(outcome, "");
        }
    }

    record Comparison(List<Compared> comparaisons) {
    }

    record Compared(String question, String premiere, String seconde, boolean identiques) {
    }

    private static final int PASSAGES = 3;
    private static final String INCOMPLETE = "ÉNONCÉ INCOMPLET";
    /** Dernière ligne du contrôle. */
    private static final Pattern RIGHT = Pattern.compile("VERDICT\\s*:\\W*JUSTE\\W*$", Pattern.CASE_INSENSITIVE);
    private static final Map<String, Object> COMPARISON = object("comparaisons", array(object("question", TEXT, "premiere", TEXT,
            "seconde", TEXT, "identiques", BOOLEAN)));

    private final StructuredModel ai;
    private final ModelGateway gateway;
    private final DocumentSearch search;
    private final String instructions;
    private final String compareInstructions;
    private final String checkInstructions;

    ExerciseSolver(StructuredModel ai, ModelGateway gateway, DocumentSearch search) throws IOException {
        this.ai = ai;
        this.gateway = gateway;
        this.search = search;
        this.instructions = instructions("exercice-resolution-v1");
        this.compareInstructions = instructions("exercice-accord-v1");
        this.checkInstructions = instructions("exercice-controle-v1");
    }

    private static String instructions(String name) throws IOException {
        return new ClassPathResource("prompts/" + name + ".txt").getContentAsString(StandardCharsets.UTF_8);
    }

    /** Échoue si l'énoncé est trop long pour ce modèle. */
    void requireRoom(String statement, LocalModel model) {
        if (room(model) < statement(statement).length()) {
            throw new InvalidRequestException("Cet exercice est trop long pour le modèle local. Coupe-le en plusieurs exercices.");
        }
    }

    /** @param lessons documents de cours où chercher des passages utiles */
    Solved solve(UUID ownerId, UUID courseId, String statement, Set<UUID> lessons, LocalModel model, StopSignal stop) {
        String task = statement(statement);
        if (room(model) < task.length()) {
            return Solved.without(Outcome.UNUSABLE);
        }
        String prompt = passages(ownerId, courseId, statement, lessons, room(model) - task.length()) + task;
        var request = new AiRequest(ownerId, AiTask.EXERCISES, model.name(), model.thinks(true), Set.of(courseId), instructions,
                List.of(new AiRequest.Message(true, prompt)));
        Optional<String> first = ai.write(request, stop);
        if (first.isEmpty()) {
            return Solved.without(Outcome.UNUSABLE);
        }
        if (first.get().contains(INCOMPLETE)) {
            return Solved.without(Outcome.INCOMPLETE);
        }
        Optional<String> second = ai.write(request, stop);
        if (second.isEmpty()) {
            return Solved.without(Outcome.UNUSABLE);
        }
        if (second.get().contains(INCOMPLETE)) {
            return Solved.without(Outcome.INCOMPLETE);
        }
        String both = task + "<premiere>\n" + harmless(first.get()) + "\n</premiere>\n<seconde>\n" + harmless(second.get())
                + "\n</seconde>\n";
        return ai.ask(new AiRequest(ownerId, AiTask.EXERCISES, model.name(), model.thinks(false), Set.of(courseId),
                        compareInstructions, List.of(new AiRequest.Message(true, both)), COMPARISON), stop, Comparison.class)
                .filter(comparison -> comparison.comparaisons() != null && !comparison.comparaisons().isEmpty())
                .map(comparison -> comparison.comparaisons().stream().allMatch(Compared::identiques)
                        ? new Solved(Outcome.AGREED, first.get()) : Solved.without(Outcome.DIFFERENT))
                .orElseGet(() -> Solved.without(Outcome.UNUSABLE));
    }

    /**
     * Cherche une erreur dans un exercice inventé, énoncé compris. Deux résolutions d'accord ne suffisent pas ici : si
     * l'énoncé est mal posé, le modèle se trompe deux fois de la même façon.
     */
    boolean flawless(UUID ownerId, UUID courseId, String statement, String solution, LocalModel model, StopSignal stop) {
        String prompt = statement(statement) + "<solution>\n" + harmless(solution) + "\n</solution>\n";
        return ai.write(new AiRequest(ownerId, AiTask.EXERCISES, model.name(), model.thinks(true), Set.of(courseId),
                checkInstructions, List.of(new AiRequest.Message(true, prompt))), stop)
                .filter(answer -> RIGHT.matcher(answer).find()).isPresent();
    }

    private static String statement(String statement) {
        return "<enonce>\n" + harmless(statement) + "\n</enonce>\n";
    }

    private int room(LocalModel model) {
        return gateway.maxPromptCharacters(model.thinks(true)) - instructions.length();
    }

    private String passages(UUID ownerId, UUID courseId, String statement, Set<UUID> lessons, int room) {
        List<Passage> found;
        try {
            found = lessons.isEmpty() ? List.of() : search.search(ownerId, new DocumentSearch.Scope(courseId, null),
                    statement.substring(0, Math.min(statement.length(), 1000)), PASSAGES * 3);
        } catch (AiException e) {
            // Sans modèle de recherche, l'exercice se résout quand même.
            found = List.of();
        }
        StringBuilder text = new StringBuilder();
        int count = 0;
        for (Passage passage : found) {
            String part = "<cours>\n" + harmless(passage.content()) + "\n</cours>\n";
            if (lessons.contains(passage.documentId()) && count < PASSAGES && text.length() + part.length() <= room) {
                text.append(part);
                count++;
            }
        }
        return text.toString();
    }
}
