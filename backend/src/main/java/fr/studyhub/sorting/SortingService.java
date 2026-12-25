package fr.studyhub.sorting;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.UUID;

import fr.studyhub.ai.Benchmark;
import fr.studyhub.ai.ModelCatalog;
import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.course.CourseView;
import fr.studyhub.document.DocumentCatalog;
import fr.studyhub.document.DocumentFormat;
import fr.studyhub.document.FileInspector;
import fr.studyhub.document.FileStorage;
import fr.studyhub.ingestion.FileOpening;
import fr.studyhub.subject.ChapterService;
import fr.studyhub.subject.ChapterView;
import fr.studyhub.subject.SubjectService;
import fr.studyhub.subject.SubjectView;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
class SortingService {

    private static final Logger log = LoggerFactory.getLogger(SortingService.class);

    private final FileStorage storage;
    private final FileInspector inspector;
    private final FileOpening opening;
    private final DocumentCatalog documents;
    private final SubjectService subjects;
    private final ChapterService chapters;
    private final CourseService courses;
    private final SortingAssistant assistant;
    private final ModelCatalog models;
    private final Benchmark benchmark;
    private final CurrentUser currentUser;

    SortingService(FileStorage storage, FileInspector inspector, FileOpening opening, DocumentCatalog documents,
            SubjectService subjects, ChapterService chapters, CourseService courses, SortingAssistant assistant,
            ModelCatalog models, Benchmark benchmark, CurrentUser currentUser) {
        this.storage = storage;
        this.inspector = inspector;
        this.opening = opening;
        this.documents = documents;
        this.subjects = subjects;
        this.chapters = chapters;
        this.courses = courses;
        this.assistant = assistant;
        this.models = models;
        this.benchmark = benchmark;
        this.currentUser = currentUser;
    }

    SortingController.Opening open(String name, InputStream content) throws IOException, InterruptedException {
        FileStorage.Received received = storage.receive(content);
        try {
            var format = inspector.inspect(received.path(), name == null ? "" : name).format();
            return new SortingController.Opening(text(received, format), documents.coursesWith(received.sha256()));
        } finally {
            storage.discard(received);
        }
    }

    /** Un fichier illisible peut quand même être rangé, d'après son nom. */
    private String text(FileStorage.Received received, DocumentFormat format) throws InterruptedException {
        try {
            return opening.read(received.path(), format);
        } catch (IOException | RuntimeException e) {
            log.warn("Début de fichier illisible : {}", e.toString());
            return "";
        }
    }

    void start(String subject, List<SortingController.NamedText> files) {
        benchmark.requireIdle();
        UUID owner = currentUser.id();
        assistant.start(owner, subject, files, places(), models.requireDefault(owner));
    }

    SortingController.Sorting state() {
        return assistant.state(currentUser.id());
    }

    void stop() {
        assistant.stop(currentUser.id());
    }

    /** Matières actives, avec leurs chapitres et leurs cours. */
    private Places places() {
        Places places = new Places();
        List<CourseView> all = courses.listActive();
        for (SubjectView subject : subjects.allById().values().stream().filter(s -> !s.archived()).toList()) {
            places.add(subject.name(), "", "");
            List<ChapterView> list = chapters.list(subject.id());
            list.forEach(chapter -> places.add(subject.name(), chapter.title(), ""));
            all.stream().filter(course -> course.subjectId().equals(subject.id())).forEach(course -> places.add(subject.name(),
                    list.stream().filter(c -> c.id().equals(course.chapterId())).map(ChapterView::title).findFirst().orElse(""),
                    course.title()));
        }
        return places;
    }
}
