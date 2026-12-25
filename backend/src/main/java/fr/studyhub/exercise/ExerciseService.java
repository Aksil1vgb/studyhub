package fr.studyhub.exercise;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import fr.studyhub.ai.Benchmark;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.ModelCatalog;
import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.document.DocumentCatalog;
import fr.studyhub.document.DocumentRole;
import fr.studyhub.document.DocumentView;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class ExerciseService {

    private final ExerciseStore store;
    private final ExerciseCollector collector;
    private final ExerciseWriter writer;
    private final ValidatedText texts;
    private final CourseService courses;
    private final DocumentCatalog documents;
    private final ModelCatalog models;
    private final Benchmark benchmark;
    private final CurrentUser currentUser;

    ExerciseService(ExerciseStore store, ExerciseCollector collector, ExerciseWriter writer, ValidatedText texts,
            CourseService courses, DocumentCatalog documents, ModelCatalog models, Benchmark benchmark, CurrentUser currentUser) {
        this.store = store;
        this.collector = collector;
        this.writer = writer;
        this.texts = texts;
        this.courses = courses;
        this.documents = documents;
        this.models = models;
        this.benchmark = benchmark;
        this.currentUser = currentUser;
    }

    // --- Liste

    ExerciseController.Overview overview(UUID courseId) {
        courses.get(courseId);
        UUID owner = currentUser.id();
        // Lu avant les exercices : à la fin du travail, la liste est complète.
        var writing = writer.newState(courseId);
        Map<UUID, ExerciseStore.LastAttempt> attempts = store.lastAttempts(owner, courseId).stream()
                .collect(Collectors.toMap(ExerciseStore.LastAttempt::exerciseId, Function.identity()));
        return new ExerciseController.Overview(store.list(owner, courseId).stream()
                .map(exercise -> ExerciseController.Line.of(exercise, attempts.get(exercise.id()))).toList(), writing);
    }

    ExerciseCollector.Result collect(UUID courseId, List<UUID> documentIds) {
        courses.get(courseId);
        return collector.collect(currentUser.id(), courseId, documentIds);
    }

    void write(UUID courseId, List<UUID> documentIds) {
        courses.get(courseId);
        CourseMaterial material = CourseMaterial.of(courseId, documentIds, texts);
        writer.startNew(currentUser.id(), courseId, material, model());
    }

    void stopWriting(UUID courseId) {
        courses.get(courseId);
        writer.stopNew(courseId);
    }

    // --- Exercice

    @Transactional
    Exercise add(UUID courseId, ExerciseController.ExerciseRequest input, Origin origin) {
        courses.get(courseId);
        if (origin == Origin.COMPUTED && input.solution().isBlank()) {
            throw new InvalidRequestException("Un exercice calculé a toujours une correction.");
        }
        UUID owner = currentUser.id();
        UUID id = store.insert(owner, courseId, origin, null, input.title().strip(), input.statement().strip());
        store.guide(owner, id, input.difficulty(), input.cleanNotions(), input.guide(), origin);
        return store.get(owner, id);
    }

    @Transactional
    Exercise update(UUID id, ExerciseController.ExerciseRequest input) {
        UUID owner = currentUser.id();
        Exercise old = store.get(owner, id);
        store.rewrite(owner, old, input.title().strip(), input.statement().strip());
        // Le calcul ne vaut que pour l'énoncé qu'il a corrigé.
        boolean outdated = old.guideOrigin() == Origin.COMPUTED && !input.statement().strip().equals(old.statement());
        Origin origin = input.guide().equals(old.guide()) && old.guideOrigin() != null && !outdated ? old.guideOrigin() : Origin.USER;
        store.guide(owner, id, input.difficulty(), input.cleanNotions(), input.guide(), origin);
        return store.get(owner, id);
    }

    /** Avec la correction : à ne montrer que pour modifier l'exercice. */
    Exercise complete(UUID id) {
        return store.get(currentUser.id(), id);
    }

    void refuseCorrection(UUID id) {
        complete(id);
        store.refuseCorrection(currentUser.id(), id);
    }

    void discard(UUID id, boolean discarded) {
        store.discard(currentUser.id(), id, discarded);
    }

    void delete(UUID id) {
        writer.stopGuide(id);
        writer.stopReview(id);
        store.delete(currentUser.id(), id);
    }

    void writeGuide(UUID id) {
        Exercise exercise = complete(id);
        if (exercise.guideOrigin() == Origin.COMPUTED) {
            throw new InvalidRequestException("Cet exercice a déjà une correction calculée par StudyHub.");
        }
        writer.startGuide(currentUser.id(), exercise, lessons(exercise), model());
    }

    private Set<UUID> lessons(Exercise exercise) {
        return documents.list(exercise.courseId()).stream().filter(d -> d.role() == DocumentRole.COURS)
                .map(DocumentView::id).collect(Collectors.toSet());
    }

    void stopGuide(UUID id) {
        complete(id);
        writer.stopGuide(id);
    }

    // --- Essai

    ExerciseController.ExerciseView view(UUID id) {
        var guiding = writer.guideState(id);
        var reviewing = writer.reviewState(id);
        return ExerciseController.ExerciseView.of(complete(id), store.attempts(currentUser.id(), id), guiding, reviewing);
    }

    void answer(UUID id, String answer) {
        store.answer(currentUser.id(), id, answer);
    }

    void hint(UUID id) {
        if (complete(id).guide().hint().isEmpty()) {
            throw new InvalidRequestException("Cet exercice n'a pas d'indice.");
        }
        store.seeHint(currentUser.id(), id);
    }

    void reveal(UUID id) {
        if (!complete(id).corrected()) {
            throw new InvalidRequestException("Cet exercice n'a pas encore de correction.");
        }
        store.reveal(currentUser.id(), id);
    }

    void finish(UUID id, ExerciseResult result) {
        store.finish(currentUser.id(), id, result);
    }

    void restart(UUID id) {
        store.open(currentUser.id(), id);
    }

    void review(UUID id) {
        Exercise exercise = complete(id);
        ExerciseAttempt attempt = store.current(currentUser.id(), id).filter(a -> !a.answer().isBlank())
                .orElseThrow(() -> new InvalidRequestException("Écris d'abord ta réponse."));
        writer.startReview(currentUser.id(), exercise, attempt, lessons(exercise), model());
    }

    void stopReview(UUID id) {
        complete(id);
        writer.stopReview(id);
    }

    private LocalModel model() {
        benchmark.requireIdle();
        return models.requireDefault(currentUser.id());
    }
}
