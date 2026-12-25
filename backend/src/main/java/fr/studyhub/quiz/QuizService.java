package fr.studyhub.quiz;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.ai.Benchmark;
import fr.studyhub.ai.ModelCatalog;
import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.stereotype.Service;

@Service
class QuizService {

    private final QuizStore store;
    private final AttemptStore attempts;
    private final QuizWriter writer;
    private final ValidatedText texts;
    private final CourseService courses;
    private final ModelCatalog models;
    private final Benchmark benchmark;
    private final CurrentUser currentUser;

    QuizService(QuizStore store, AttemptStore attempts, QuizWriter writer, ValidatedText texts, CourseService courses,
            ModelCatalog models, Benchmark benchmark, CurrentUser currentUser) {
        this.store = store;
        this.attempts = attempts;
        this.writer = writer;
        this.texts = texts;
        this.courses = courses;
        this.models = models;
        this.benchmark = benchmark;
        this.currentUser = currentUser;
    }

    QuizController.Overview overview(UUID courseId) {
        courses.get(courseId);
        UUID owner = currentUser.id();
        var writing = writer.state(courseId);
        return new QuizController.Overview(store.counts(owner, courseId), store.mistakes(owner, courseId),
                attempts.list(owner, courseId), writing);
    }

    void write(UUID courseId, List<UUID> documentIds) {
        courses.get(courseId);
        CourseMaterial material = CourseMaterial.of(courseId, documentIds, texts);
        benchmark.requireIdle();
        writer.start(currentUser.id(), courseId, material, models.requireDefault(currentUser.id()));
    }

    void stop(UUID courseId) {
        courses.get(courseId);
        writer.stop(courseId);
    }

    // --- Questions

    List<QuizQuestion> questions(UUID courseId) {
        courses.get(courseId);
        return store.list(currentUser.id(), courseId);
    }

    QuizQuestion add(UUID courseId, Level level, String statement, List<Choice> choices) {
        courses.get(courseId);
        UUID owner = currentUser.id();
        return store.get(owner, store.insert(owner, courseId, Origin.USER, null, level, statement.strip(), usable(choices)));
    }

    QuizQuestion update(UUID id, Level level, String statement, List<Choice> choices) {
        UUID owner = currentUser.id();
        store.update(owner, store.get(owner, id), level, statement.strip(), usable(choices));
        return store.get(owner, id);
    }

    void discard(UUID id, boolean discarded) {
        store.discard(currentUser.id(), id, discarded);
    }

    void delete(UUID id) {
        store.delete(currentUser.id(), id);
    }

    private static List<Choice> usable(List<Choice> choices) {
        List<Choice> clean = choices.stream()
                .map(choice -> new Choice(choice.text().strip(), choice.correct(), choice.explanation().strip())).toList();
        Set<String> texts = new HashSet<>();
        if (!clean.stream().allMatch(choice -> texts.add(choice.text()))) {
            throw new InvalidRequestException("Deux choix sont identiques.");
        }
        if (clean.stream().noneMatch(Choice::correct) || clean.stream().allMatch(Choice::correct)) {
            throw new InvalidRequestException("Il faut au moins un choix juste et un choix faux.");
        }
        return clean;
    }

    // --- Séries

    Attempt start(UUID courseId, QuizStore.Selection selection, boolean immediate) {
        courses.get(courseId);
        UUID owner = currentUser.id();
        List<QuizQuestion> questions = store.select(owner, courseId, selection);
        if (questions.isEmpty()) {
            throw new InvalidRequestException("Aucune question ne correspond à ce choix.");
        }
        return attempts.get(owner, attempts.start(owner, courseId, immediate, questions));
    }

    Attempt attempt(UUID id) {
        return attempts.get(currentUser.id(), id);
    }

    Attempt answer(UUID id, int number, List<Integer> chosen) {
        attempts.answer(currentUser.id(), id, number, chosen);
        return attempt(id);
    }

    Attempt finish(UUID id) {
        attempts.finish(currentUser.id(), id);
        return attempt(id);
    }

    void abandon(UUID id) {
        attempts.abandon(currentUser.id(), id);
    }
}
