package fr.studyhub.quiz;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.quiz.PreparationStore.State;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.subject.SubjectService;

import org.springframework.stereotype.Service;

/** Préparation des questions de plusieurs cours à la suite, par exemple pendant la nuit. */
@Service
class PreparationService {

    private final PreparationStore store;
    private final QuizStore quiz;
    private final QuizWriter writer;
    private final ValidatedText texts;
    private final CourseService courses;
    private final SubjectService subjects;
    private final CurrentUser currentUser;

    PreparationService(PreparationStore store, QuizStore quiz, QuizWriter writer, ValidatedText texts, CourseService courses,
            SubjectService subjects, CurrentUser currentUser) {
        this.store = store;
        this.quiz = quiz;
        this.writer = writer;
        this.texts = texts;
        this.courses = courses;
        this.subjects = subjects;
        this.currentUser = currentUser;
    }

    List<PreparationController.Progress> progress() {
        return store.list(currentUser.id()).stream().map(entry -> {
            var writing = entry.state() == State.RUNNING ? writer.state(entry.courseId()) : null;
            boolean reading = writing != null && writing.running();
            return new PreparationController.Progress(entry.courseId(), entry.title(), entry.state(), entry.found(),
                    reading ? writing.done() : 0, reading ? writing.total() : 0,
                    reading ? writing.skipped() : entry.skipped(), entry.message());
        }).toList();
    }

    /** Cours de cette matière, avec ce qu'il y a à lire et les questions déjà prêtes. */
    List<PreparationController.Candidate> candidates(UUID subjectId) {
        subjects.get(subjectId);
        UUID owner = currentUser.id();
        var readable = texts.toRead(owner);
        var questions = quiz.counts(owner);
        return courses.ofSubject(subjectId).stream().map(course -> new PreparationController.Candidate(course.id(),
                course.title(), readable.getOrDefault(course.id(), ValidatedText.NOTHING).pages(),
                questions.getOrDefault(course.id(), Map.of()).values().stream().mapToInt(Integer::intValue).sum())).toList();
    }

    void add(List<UUID> courseIds) {
        UUID owner = currentUser.id();
        var readable = texts.toRead(owner);
        for (UUID courseId : courseIds) {
            var course = courses.get(courseId);
            if (!readable.containsKey(courseId)) {
                throw new InvalidRequestException("« %s » n'a aucun document validé à lire.".formatted(course.title()));
            }
        }
        store.add(owner, List.copyOf(new LinkedHashSet<>(courseIds)));
    }

    /** Arrête tout en gardant les questions déjà vérifiées. Sans rien à arrêter, efface le bilan. */
    void stop() {
        UUID owner = currentUser.id();
        if (store.isPending(owner)) {
            store.stop(owner).ifPresent(writer::stop);
        } else {
            store.clear(owner);
        }
    }
}
