package fr.studyhub.ingestion;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.document.DocumentCatalog;
import fr.studyhub.document.DocumentRole;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.stereotype.Service;

/** Contenu relu et validé d'un document, pour en tirer de quoi réviser. */
@Service
public class ValidatedText {

    /** {@code edited} : le texte n'est plus une copie exacte du document. */
    public record Item(ItemType type, String title, String content, int pageStart, int pageEnd, boolean edited) {
    }

    public record Content(UUID documentId, UUID courseId, String title, List<PageView> pages, List<Section> sections,
            List<Item> items) {
    }

    /** Documents à lire d'un cours pour en tirer des questions, et leur nombre de pages. */
    public record ToRead(List<UUID> documentIds, int pages) {
    }

    public static final ToRead NOTHING = new ToRead(List.of(), 0);

    private final AnalysisStore store;
    private final DocumentCatalog documents;
    private final CurrentUser currentUser;

    ValidatedText(AnalysisStore store, DocumentCatalog documents, CurrentUser currentUser) {
        this.store = store;
        this.documents = documents;
        this.currentUser = currentUser;
    }

    public boolean isValidated(UUID documentId) {
        return store.get(currentUser.id(), documentId).state() == AnalysisState.VALIDATED;
    }

    /** Échoue si le document n'est pas validé : son texte n'a pas encore été relu. */
    public Content of(UUID documentId) {
        return of(currentUser.id(), documentId);
    }

    /** Hors de toute requête. */
    public Content of(UUID ownerId, UUID documentId) {
        var document = documents.current(ownerId, documentId);
        if (store.get(ownerId, documentId).state() != AnalysisState.VALIDATED) {
            throw new InvalidRequestException("« %s » n'est pas validé. Relis-le d'abord.".formatted(document.title()));
        }
        UUID versionId = document.versionId();
        List<Item> items = store.items(versionId).stream().filter(item -> item.status() == ItemView.Status.VALIDATED)
                .map(item -> new Item(item.type(), item.title(), item.content(), item.pageStart(), item.pageEnd(),
                        item.edited()))
                .toList();
        return new Content(documentId, document.courseId(), document.title(), store.pages(versionId),
                store.sections(versionId), items);
    }

    /** Par cours, ses documents de cours validés, ou à défaut tous ses documents validés. Sans rien à lire, il est absent. */
    public Map<UUID, ToRead> toRead(UUID ownerId) {
        return store.validated(ownerId).stream().collect(Collectors.groupingBy(AnalysisStore.Validated::courseId,
                Collectors.collectingAndThen(Collectors.toList(), all -> {
                    var lessons = all.stream().filter(document -> document.role() == DocumentRole.COURS).toList();
                    var chosen = lessons.isEmpty() ? all : lessons;
                    return new ToRead(chosen.stream().map(AnalysisStore.Validated::documentId).toList(),
                            chosen.stream().mapToInt(AnalysisStore.Validated::pages).sum());
                })));
    }
}
