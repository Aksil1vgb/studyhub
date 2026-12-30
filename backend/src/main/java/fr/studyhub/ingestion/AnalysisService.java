package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ai.Benchmark;
import fr.studyhub.ai.ModelCatalog;
import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.document.DocumentCatalog;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;
import fr.studyhub.shared.UnusableFileException;

import org.springframework.stereotype.Service;

/** Relecture et correction de ce que l'analyse a trouvé. */
@Service
class AnalysisService {

    record Details(AnalysisView analysis, List<Section> sections, List<ItemView> items, BackgroundJobs.State search) {
    }

    private final AnalysisStore store;
    private final ItemFinder finder;
    private final PdfRendition rendition;
    private final DocumentCatalog documents;
    private final CourseService courses;
    private final ModelCatalog models;
    private final Benchmark benchmark;
    private final CurrentUser currentUser;

    AnalysisService(AnalysisStore store, ItemFinder finder, PdfRendition rendition, DocumentCatalog documents,
            CourseService courses, ModelCatalog models, Benchmark benchmark, CurrentUser currentUser) {
        this.store = store;
        this.finder = finder;
        this.rendition = rendition;
        this.documents = documents;
        this.courses = courses;
        this.models = models;
        this.benchmark = benchmark;
        this.currentUser = currentUser;
    }

    List<AnalysisView> list() {
        return store.list(currentUser.id());
    }

    Details get(UUID documentId) {
        UUID versionId = version(documentId);
        return new Details(store.get(currentUser.id(), documentId), store.sections(versionId), store.items(versionId),
                finder.state(versionId));
    }

    PageView page(UUID documentId, int number) {
        return store.page(version(documentId), number)
                .orElseThrow(() -> new NotFoundException("Le texte de cette page n'est pas disponible."));
    }

    PageView editPage(UUID documentId, int number, String content) {
        UUID versionId = readable(documentId);
        page(documentId, number);
        store.editPage(versionId, number, content.replace("\r\n", "\n").strip());
        return page(documentId, number);
    }

    List<Section> replaceSections(UUID documentId, List<Section> sections) {
        UUID versionId = readable(documentId);
        sections.forEach(section -> page(documentId, section.page()));
        store.replaceSections(currentUser.id(), versionId,
                sections.stream().map(s -> new Section(s.level(), s.title().strip(), s.page())).toList());
        return store.sections(versionId);
    }

    ItemView addItem(UUID documentId, ItemType type, String title, String content, int page) {
        UUID versionId = readable(documentId);
        page(documentId, page);
        UUID id = store.insertItem(currentUser.id(), versionId,
                new DetectedItem(type, title.strip(), content.strip(), page, page), ItemView.Origin.USER);
        return item(versionId, id);
    }

    ItemView updateItem(UUID documentId, UUID id, ItemType type, String title, String content, int page,
            ItemView.Status status) {
        UUID versionId = readable(documentId);
        ItemView old = item(versionId, id);
        page(documentId, page);
        String text = content.replace("\r\n", "\n").strip();
        // La page de fin suit la page de début quand celle-ci est corrigée.
        int pageCount = store.get(currentUser.id(), documentId).pageCount();
        int pageEnd = Math.min(page + old.pageEnd() - old.pageStart(), pageCount);
        store.updateItem(versionId, new ItemView(id, type, title.strip(), text, page, pageEnd, status, old.origin(),
                old.edited() || !text.equals(old.content())));
        return item(versionId, id);
    }

    void deleteItem(UUID documentId, UUID id) {
        UUID versionId = readable(documentId);
        if (item(versionId, id).origin() != ItemView.Origin.USER) {
            throw new InvalidRequestException("Un passage repéré automatiquement s'écarte, il ne se supprime pas.");
        }
        store.deleteItem(versionId, id);
    }

    void validate(UUID documentId) {
        if (!store.validate(version(documentId))) {
            throw notReady();
        }
    }

    /** Valide d'un coup tous les documents d'un cours qui attendent une relecture. Renvoie leur nombre. */
    int validateCourse(UUID courseId) {
        courses.get(courseId);
        return (int) store.versionsToReview(currentUser.id(), courseId).stream().filter(store::validate).count();
    }

    void restart(UUID documentId) {
        UUID versionId = version(documentId);
        finder.stop(versionId);
        store.restart(currentUser.id(), versionId);
    }

    void search(UUID documentId) {
        UUID versionId = readable(documentId);
        benchmark.requireIdle();
        finder.start(currentUser.id(), documents.get(documentId).courseId(), documentId, versionId,
                models.requireDefault(currentUser.id()));
    }

    void stopSearch(UUID documentId) {
        finder.stop(version(documentId));
    }

    /** L'original, ou sa conversion. La première demande d'un DOCX ou d'un PPTX peut prendre plusieurs secondes. */
    Path pdf(UUID documentId) {
        DocumentCatalog.StoredFile file = documents.file(documentId);
        if (file.format().isText()) {
            throw new NotFoundException("Ce document n'a pas de version PDF.");
        }
        try {
            return rendition.of(file.versionId(), file.format());
        } catch (IOException e) {
            var unusable = new UnusableFileException(
                    "Ce document n'a pas pu être converti pour l'affichage. Télécharge l'original pour le lire.");
            unusable.initCause(e);
            throw unusable;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    /** Vérifie aussi que le document appartient au compte connecté. */
    private UUID version(UUID documentId) {
        return documents.file(documentId).versionId();
    }

    private UUID readable(UUID documentId) {
        UUID versionId = version(documentId);
        AnalysisState state = store.get(currentUser.id(), documentId).state();
        if (state != AnalysisState.TO_REVIEW && state != AnalysisState.VALIDATED) {
            throw notReady();
        }
        return versionId;
    }

    private ItemView item(UUID versionId, UUID id) {
        return store.item(versionId, id)
                .orElseThrow(() -> new NotFoundException("Ce passage n'existe pas ou a été supprimé."));
    }

    private static InvalidRequestException notReady() {
        return new InvalidRequestException("L'analyse de ce document n'est pas terminée.");
    }
}
