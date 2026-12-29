package fr.studyhub.document;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Documents du compte connecté, côté base de données. */
@Service
@Transactional
public class DocumentCatalog {

    public record StoredFile(UUID versionId, String originalName, DocumentFormat format) {
    }

    public record Current(UUID courseId, String title, UUID versionId) {
    }

    private final DocumentRepository documents;
    private final DocumentVersionRepository versions;
    private final ReadingLog readings;
    private final CourseService courses;
    private final CurrentUser currentUser;

    DocumentCatalog(DocumentRepository documents, DocumentVersionRepository versions, ReadingLog readings,
            CourseService courses, CurrentUser currentUser) {
        this.documents = documents;
        this.versions = versions;
        this.readings = readings;
        this.courses = courses;
        this.currentUser = currentUser;
    }

    @Transactional(readOnly = true)
    public List<DocumentView> list(UUID courseId) {
        courses.get(courseId);
        List<Document> list = documents.findByCourseIdAndOwnerIdOrderByCreatedAt(courseId, currentUser.id());
        return views(list);
    }

    /** Documents ouverts le plus récemment. */
    @Transactional(readOnly = true)
    public List<DocumentView> recent(int limit) {
        List<UUID> ids = readings.recent(currentUser.id(), limit);
        Map<UUID, DocumentView> byId = views(documents.findAllById(ids)).stream()
                .collect(Collectors.toMap(DocumentView::id, Function.identity()));
        return ids.stream().map(byId::get).toList();
    }

    /** Nombre de documents par cours. Un cours sans document n'y figure pas. */
    @Transactional(readOnly = true)
    public Map<UUID, Long> countByCourse() {
        return documents.countByCourse(currentUser.id()).stream().collect(Collectors
                .toMap(DocumentRepository.CourseCount::getCourseId, DocumentRepository.CourseCount::getDocuments));
    }

    @Transactional(readOnly = true)
    public DocumentView get(UUID id) {
        return views(List.of(find(id))).getFirst();
    }

    @Transactional(readOnly = true)
    public StoredFile file(UUID id) {
        find(id);
        DocumentVersion version = currentVersion(id);
        return new StoredFile(version.getId(), version.getOriginalName(), version.getFormat());
    }

    /** Hors de toute requête : le propriétaire est donné. */
    @Transactional(readOnly = true)
    public Current current(UUID ownerId, UUID id) {
        Document document = find(ownerId, id);
        return new Current(document.getCourseId(), document.getTitle(), currentVersions(ownerId, List.of(id)).get(id).getId());
    }

    /** Titres des cours qui contiennent déjà ce fichier, à l'octet près. */
    @Transactional(readOnly = true)
    public List<String> coursesWith(String sha256) {
        return documents.coursesWithContent(currentUser.id(), sha256);
    }

    /** Échoue si le cours n'existe pas ou contient déjà ce fichier. */
    @Transactional(readOnly = true)
    void requireNew(UUID courseId, String sha256) {
        courses.get(courseId);
        documents.titlesWithContent(courseId, currentUser.id(), sha256).stream().findFirst().ifPresent(title -> {
            throw new InvalidRequestException("Ce fichier est déjà dans le cours, sous le nom « %s ».".formatted(title));
        });
    }

    DocumentVersion add(UUID courseId, String title, DocumentRole role, String originalName, FileStorage.Received file,
            FileInspector.Result inspection) {
        requireNew(courseId, file.sha256());
        UUID owner = currentUser.id();
        Document document = documents.save(new Document(owner, courseId, title, role));
        return versions.save(new DocumentVersion(owner, document.getId(), 1, originalName, inspection.format(),
                file.size(), file.sha256(), inspection.pageCount()));
    }

    DocumentView update(UUID id, UUID courseId, String title, DocumentRole role) {
        Document document = find(id);
        courses.get(courseId);
        document.describe(courseId, title, role);
        return views(List.of(document)).getFirst();
    }

    void recordReading(UUID id, int page) {
        find(id);
        readings.record(currentUser.id(), id, page);
    }

    /** Le fichier est effacé du disque ensuite, par {@link DeletedFileCleaner}. */
    void delete(UUID id) {
        documents.delete(find(id));
    }

    private Document find(UUID id) {
        return find(currentUser.id(), id);
    }

    private Document find(UUID ownerId, UUID id) {
        return documents.findByIdAndOwnerId(id, ownerId)
                .orElseThrow(() -> new NotFoundException("Ce document n'existe pas ou a été supprimé."));
    }

    private DocumentVersion currentVersion(UUID documentId) {
        return currentVersions(currentUser.id(), List.of(documentId)).get(documentId);
    }

    private Map<UUID, DocumentVersion> currentVersions(UUID ownerId, Collection<UUID> documentIds) {
        return versions.findByOwnerIdAndDocumentIdInOrderByNumber(ownerId, documentIds).stream()
                .collect(Collectors.toMap(DocumentVersion::getDocumentId, Function.identity(), (older, newer) -> newer));
    }

    private List<DocumentView> views(List<Document> list) {
        List<UUID> ids = list.stream().map(Document::getId).toList();
        Map<UUID, DocumentVersion> files = currentVersions(currentUser.id(), ids);
        Map<UUID, ReadingLog.Reading> read = readings.of(currentUser.id(), ids);
        return list.stream().map(d -> view(d, files.get(d.getId()), read.get(d.getId()))).toList();
    }

    private static DocumentView view(Document d, DocumentVersion v, ReadingLog.Reading reading) {
        return new DocumentView(d.getId(), d.getCourseId(), d.getTitle(), d.getRole(), v.getOriginalName(),
                v.getFormat(), v.getSizeBytes(), v.getPageCount(), d.getCreatedAt(),
                reading == null ? null : reading.lastPage(), reading == null ? null : reading.openedAt());
    }
}
