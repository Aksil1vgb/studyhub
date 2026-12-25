package fr.studyhub.visual;

import java.util.List;
import java.util.UUID;

import fr.studyhub.ai.Benchmark;
import fr.studyhub.ai.ModelCatalog;
import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;

import org.springframework.stereotype.Service;

@Service
class VisualService {

    private final VisualStore store;
    private final VisualWriter writer;
    private final ValidatedText texts;
    private final CourseService courses;
    private final ModelCatalog models;
    private final Benchmark benchmark;
    private final CurrentUser currentUser;

    VisualService(VisualStore store, VisualWriter writer, ValidatedText texts, CourseService courses, ModelCatalog models,
            Benchmark benchmark, CurrentUser currentUser) {
        this.store = store;
        this.writer = writer;
        this.texts = texts;
        this.courses = courses;
        this.models = models;
        this.benchmark = benchmark;
        this.currentUser = currentUser;
    }

    VisualController.Visuals list(UUID courseId) {
        courses.get(courseId);
        // Lu avant les visuels : à la fin du travail, la liste est complète.
        var writing = writer.state(courseId);
        return new VisualController.Visuals(store.list(currentUser.id(), courseId), writing);
    }

    Visual get(UUID id) {
        return store.get(currentUser.id(), id);
    }

    Visual add(UUID courseId, VisualController.VisualRequest input) {
        courses.get(courseId);
        return get(store.insert(currentUser.id(), courseId, Origin.USER, null, input.title().strip(), input.note().strip(), input.config()));
    }

    Visual update(UUID id, VisualController.VisualRequest input) {
        store.update(currentUser.id(), get(id), input.title().strip(), input.note().strip(), input.config());
        return get(id);
    }

    void discard(UUID id, boolean discarded) {
        store.discard(currentUser.id(), id, discarded);
    }

    void delete(UUID id) {
        store.delete(currentUser.id(), id);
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
}
