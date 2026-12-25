package fr.studyhub.ingestion;

import java.util.List;
import java.util.UUID;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.document.DocumentCatalog;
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
        var document = documents.get(documentId);
        if (!isValidated(documentId)) {
            throw new InvalidRequestException("« %s » n'est pas validé. Relis-le d'abord.".formatted(document.title()));
        }
        UUID versionId = documents.file(documentId).versionId();
        List<Item> items = store.items(versionId).stream().filter(item -> item.status() == ItemView.Status.VALIDATED)
                .map(item -> new Item(item.type(), item.title(), item.content(), item.pageStart(), item.pageEnd(),
                        item.edited()))
                .toList();
        return new Content(documentId, document.courseId(), document.title(), store.pages(versionId),
                store.sections(versionId), items);
    }
}
