package fr.studyhub.assistant;

import java.util.List;
import java.util.UUID;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.subject.SubjectService;

import org.springframework.stereotype.Service;

@Service
class ConversationService {

    private static final int TITLE_LENGTH = 80;

    /** {@code answering} : une réponse est en cours de rédaction. */
    record Details(ConversationView conversation, List<MessageView> messages, boolean answering) {
    }

    private final ConversationStore store;
    private final AnswerService answers;
    private final CourseService courses;
    private final SubjectService subjects;
    private final CurrentUser currentUser;

    ConversationService(ConversationStore store, AnswerService answers, CourseService courses,
            SubjectService subjects, CurrentUser currentUser) {
        this.store = store;
        this.answers = answers;
        this.courses = courses;
        this.subjects = subjects;
        this.currentUser = currentUser;
    }

    List<ConversationView> list() {
        return store.list(currentUser.id());
    }

    Details get(UUID id) {
        // Lu avant les messages : une réponse finie entre les deux est alors annoncée en cours, jamais oubliée.
        boolean answering = answers.isAnswering(id);
        return new Details(store.get(currentUser.id(), id),
                store.messages(currentUser.id(), id).stream().map(ConversationStore.StoredMessage::view).toList(), answering);
    }

    /** Commence une conversation avec sa première question, dont elle prend le titre. */
    Details start(UUID courseId, UUID subjectId, String question) {
        requireScope(courseId, subjectId);
        UUID id = store.create(currentUser.id(), title(question), courseId, subjectId);
        return ask(id, question);
    }

    Details ask(UUID id, String question) {
        answers.requireIdle(id);
        store.addQuestion(currentUser.id(), id, question.strip());
        return get(id);
    }

    ConversationView update(UUID id, String title, UUID courseId, UUID subjectId) {
        store.get(currentUser.id(), id);
        requireScope(courseId, subjectId);
        store.update(currentUser.id(), id, title.strip(), courseId, subjectId);
        return store.get(currentUser.id(), id);
    }

    void stop(UUID id) {
        store.get(currentUser.id(), id);
        answers.stop(id);
    }

    void delete(UUID id) {
        store.get(currentUser.id(), id);
        answers.stop(id);
        store.delete(currentUser.id(), id);
    }

    private void requireScope(UUID courseId, UUID subjectId) {
        if (courseId != null && subjectId != null) {
            throw new InvalidRequestException("Choisis un cours ou une matière, pas les deux.");
        }
        if (courseId != null) {
            courses.get(courseId);
        }
        if (subjectId != null) {
            subjects.get(subjectId);
        }
    }

    private static String title(String question) {
        String line = question.strip().replaceAll("\\s+", " ");
        if (line.length() <= TITLE_LENGTH) {
            return line;
        }
        int space = line.lastIndexOf(' ', TITLE_LENGTH);
        return line.substring(0, space > 0 ? space : TITLE_LENGTH) + "…";
    }
}
