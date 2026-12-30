package fr.studyhub.flashcard;

import static fr.studyhub.ai.JsonFormat.NUMBER;
import static fr.studyhub.ai.JsonFormat.TEXT;
import static fr.studyhub.ai.JsonFormat.array;
import static fr.studyhub.ai.JsonFormat.object;
import static fr.studyhub.ai.ModelText.clean;
import static fr.studyhub.ai.ModelText.plain;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.StructuredModel;
import fr.studyhub.notification.Notice;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Fait proposer des cartes à un modèle local. Chacune doit citer un passage que StudyHub retrouve dans le document. */
@Component
class FlashcardWriter {

    private record Key(UUID courseId) {
    }

    record Reply(List<Candidate> cartes) {
    }

    record Candidate(String question, String reponse, int page, String citation) {
    }

    private static final int MAX_QUESTION = 300;
    private static final int MAX_ANSWER = 800;
    private static final Map<String, Object> FORMAT = object("cartes", array(object("question", TEXT, "reponse", TEXT,
            "page", NUMBER, "citation", TEXT)));

    private final StructuredModel ai;
    private final BackgroundJobs jobs;
    private final FlashcardStore store;
    private final String instructions;

    FlashcardWriter(StructuredModel ai, BackgroundJobs jobs, FlashcardStore store) throws IOException {
        this.ai = ai;
        this.jobs = jobs;
        this.store = store;
        this.instructions = new ClassPathResource("prompts/cartes-v1.txt").getContentAsString(StandardCharsets.UTF_8);
    }

    BackgroundJobs.State state(UUID courseId) {
        return jobs.state(new Key(courseId));
    }

    void stop(UUID courseId) {
        jobs.stop(new Key(courseId));
    }

    /** Les cartes s'ajoutent au fur et à mesure : un arrêt garde celles déjà trouvées. */
    void start(UUID ownerId, UUID courseId, CourseMaterial material, LocalModel model) {
        jobs.start(new Key(courseId), material.pageCount(),
                new BackgroundJobs.Announcement(ownerId, Notice.Kind.FLASHCARDS, "FLASHCARDS", courseId, courseId,
                        "/cours/" + courseId + "/flashcards", state -> "Flashcards prêtes : " + Notice.count(state.found(), "nouvelle carte", "nouvelles cartes"),
                        "La préparation des cartes n'a pas abouti"),
                run -> material.read(run,
                reading -> ai.ask(new AiRequest(ownerId, AiTask.FLASHCARDS, model.name(), model.thinks(false),
                        Set.of(courseId), instructions, List.of(new AiRequest.Message(true, reading.pages().prompt())),
                        FORMAT), run.stop(), Reply.class).filter(reply -> reply.cartes() != null),
                (reading, reply) -> keep(ownerId, courseId, reading, reply)));
    }

    private int keep(UUID ownerId, UUID courseId, CourseMaterial.Reading reading, Reply reply) {
        // Les cartes écartées comptent aussi : elles ne doivent pas revenir.
        Set<String> known = store.list(ownerId, courseId).stream().map(card -> plain(card.question()))
                .collect(Collectors.toSet());
        int added = 0;
        for (Candidate candidate : reply.cartes()) {
            String question = clean(candidate.question());
            String answer = clean(candidate.reponse());
            boolean usable = !question.isEmpty() && question.length() <= MAX_QUESTION && !answer.isEmpty()
                    && answer.length() <= MAX_ANSWER && !revealed(question, answer);
            var source = usable ? reading.cited(candidate.page(), candidate.citation()) : null;
            if (source != null && source.isPresent() && known.add(plain(question))) {
                // Pas d'explication du modèle : rien ne permettrait de la vérifier. Le passage du cours en tient lieu.
                store.insert(ownerId, courseId, Origin.AI, source.get(), question, answer, "");
                added++;
            }
        }
        return added;
    }

    /** Une question qui contient déjà sa réponse n'entraîne pas la mémoire. */
    private static boolean revealed(String question, String answer) {
        String plain = plain(answer);
        return plain.length() > 3 && (" " + plain(question) + " ").contains(" " + plain + " ");
    }
}
