package fr.studyhub.synthesis;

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
class SummaryService {

    private final SummaryStore store;
    private final SummaryWriter writer;
    private final ValidatedText texts;
    private final CourseService courses;
    private final ModelCatalog models;
    private final Benchmark benchmark;
    private final CurrentUser currentUser;

    SummaryService(SummaryStore store, SummaryWriter writer, ValidatedText texts, CourseService courses,
            ModelCatalog models, Benchmark benchmark, CurrentUser currentUser) {
        this.store = store;
        this.writer = writer;
        this.texts = texts;
        this.courses = courses;
        this.models = models;
        this.benchmark = benchmark;
        this.currentUser = currentUser;
    }

    SummaryController.SummaryView get(UUID courseId) {
        courses.get(courseId);
        // Lu avant les points : une rédaction qui se termine entre les deux ne doit pas paraître finie sans ses points.
        var writing = writer.state(courseId);
        return new SummaryController.SummaryView(store.list(currentUser.id(), courseId), writing);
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

    SummaryPoint add(UUID courseId, SummarySection section, String content) {
        courses.get(courseId);
        UUID id = store.add(currentUser.id(), courseId,
                new SummaryPoint(null, section, content.strip(), Origin.USER, false, null));
        return store.get(currentUser.id(), id);
    }

    SummaryPoint update(UUID id, SummarySection section, String content) {
        UUID owner = currentUser.id();
        store.update(owner, store.courseOf(owner, store.get(owner, id).id()), store.get(owner, id), section, content.strip());
        return store.get(owner, id);
    }

    void arrange(UUID courseId, SummarySection section, List<UUID> ids) {
        courses.get(courseId);
        store.arrange(currentUser.id(), courseId, section, ids);
    }

    void delete(UUID id) {
        store.delete(currentUser.id(), id);
    }
}
