package fr.studyhub.assistant;

import static fr.studyhub.ai.ModelText.harmless;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.course.CourseService;
import fr.studyhub.course.CourseView;
import fr.studyhub.search.Passage;
import fr.studyhub.subject.SubjectService;
import fr.studyhub.subject.SubjectView;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Prépare ce que le modèle reçoit : consignes, cours choisi, passages trouvés et partie récente de la conversation. */
@Component
class PromptBuilder {

    /** {@code courseIds} : cours dont une information figure dans le texte envoyé, historique compris. */
    record Prepared(String system, List<AiRequest.Message> messages, Set<UUID> courseIds) {
    }

    /** Titres du cours ou de la matière choisis pour la conversation. */
    record Context(String text, Set<UUID> courseIds) {
    }

    /** Part de la demande laissée aux passages : le reste sert aux consignes, à la question et à l'historique. */
    private static final double PASSAGES_SHARE = 0.6;

    private final CourseService courses;
    private final SubjectService subjects;
    private final String generalInstructions;
    private final String sourcesInstructions;

    PromptBuilder(CourseService courses, SubjectService subjects) throws IOException {
        this.courses = courses;
        this.subjects = subjects;
        this.generalInstructions = instructions("assistant-v2");
        this.sourcesInstructions = instructions("sources-v1");
    }

    private static String instructions(String name) throws IOException {
        return new ClassPathResource("prompts/" + name + ".txt").getContentAsString(StandardCharsets.UTF_8);
    }

    /** Premiers passages qui tiennent dans la demande. Toujours au moins un. */
    static List<Passage> fitting(List<Passage> passages, int maxCharacters) {
        double available = maxCharacters * PASSAGES_SHARE;
        int count = 0;
        while (count < passages.size() && (available -= passages.get(count).content().length()) >= 0) {
            count++;
        }
        return passages.subList(0, Math.max(count, Math.min(1, passages.size())));
    }

    /**
     * Partie de la conversation qui peut partir chez ce fournisseur : ce qu'il a déjà reçu, et ce qui porte sur un cours,
     * que la passerelle contrôle ensuite. Un échange sans cours n'est couvert par aucune autorisation : il reste ici, sauf
     * si {@code everything} le demande.
     */
    static List<ConversationStore.StoredMessage> sendable(List<ConversationStore.StoredMessage> messages,
            UUID providerId, boolean everything) {
        if (everything) {
            return messages;
        }
        List<ConversationStore.StoredMessage> kept = new ArrayList<>();
        for (int i = 0; i + 2 < messages.size(); i++) {
            ConversationStore.StoredMessage answer = messages.get(i + 1);
            if (messages.get(i).view().role() != MessageView.Role.USER || answer.view().role() == MessageView.Role.USER) {
                continue;
            }
            MessageView.Provider provider = answer.view().provider();
            if (!answer.courseIds().isEmpty() || provider != null && providerId.equals(provider.id())) {
                kept.add(messages.get(i));
                kept.add(answer);
            }
        }
        kept.add(messages.getLast());
        return kept;
    }

    /**
     * {@code messages} se termine par la question. Les échanges les plus anciens sont retirés s'il manque de place.
     * Sans passage, le modèle répond avec ses connaissances ; avec des passages, seulement d'après eux.
     */
    Prepared prepare(Context context, List<ConversationStore.StoredMessage> messages, List<Passage> passages,
            int maxCharacters) {
        Set<UUID> courseIds = new HashSet<>(context.courseIds());
        passages.forEach(passage -> courseIds.add(passage.courseId()));
        String system = (passages.isEmpty() ? generalInstructions : sourcesInstructions) + context.text();
        String sources = sources(passages);
        int available = maxCharacters - system.length() - sources.length();
        Deque<AiRequest.Message> kept = new ArrayDeque<>();
        for (ConversationStore.StoredMessage message : messages.reversed()) {
            boolean question = kept.isEmpty();
            boolean fromUser = message.view().role() == MessageView.Role.USER;
            String text = fromUser ? message.view().content() : Citations.strip(message.view().content());
            available -= text.length();
            // La question elle-même est toujours envoyée.
            if (available < 0 && !question) {
                break;
            }
            kept.addFirst(new AiRequest.Message(fromUser, question && !passages.isEmpty() ? sources + "Question : " + text : text));
            courseIds.addAll(message.courseIds());
        }
        // Une réponse sans sa question n'aurait pas de sens pour le modèle.
        while (kept.size() > 1 && !kept.getFirst().fromUser()) {
            kept.removeFirst();
        }
        return new Prepared(system, List.copyOf(kept), courseIds);
    }

    private static String sources(List<Passage> passages) {
        var text = new StringBuilder();
        for (int i = 0; i < passages.size(); i++) {
            Passage passage = passages.get(i);
            text.append("<source ref=\"S").append(i + 1).append("\">\nDocument : ").append(harmless(passage.title()));
            if (!passage.section().isEmpty()) {
                text.append("\nPartie : ").append(harmless(passage.section()));
            }
            text.append("\n\n").append(harmless(passage.content())).append("\n</source>\n\n");
        }
        return text.toString();
    }

    /** Utilise le compte connecté : à appeler pendant la requête. */
    Context context(ConversationView conversation) {
        if (conversation.courseId() != null) {
            CourseView course = courses.get(conversation.courseId());
            return new Context(context(subjects.get(course.subjectId()), List.of(course)), Set.of(course.id()));
        }
        if (conversation.subjectId() != null) {
            List<CourseView> all = courses.ofSubject(conversation.subjectId());
            return new Context(context(subjects.get(conversation.subjectId()), all),
                    all.stream().map(CourseView::id).collect(Collectors.toSet()));
        }
        return new Context("", Set.of());
    }

    private static String context(SubjectView subject, List<CourseView> courses) {
        return "\n<contexte>\nMatière : " + described(subject.name(), subject.description()) + "\n"
                + courses.stream().map(course -> "Cours : " + described(course.title(),
                        courses.size() == 1 ? course.description() : "")).collect(Collectors.joining("\n"))
                + "\n</contexte>\n";
    }

    private static String described(String name, String description) {
        return harmless(description.isEmpty() ? name : name + " (" + description + ")");
    }
}
