package fr.studyhub.document;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Import d'un fichier. La réception et l'analyse se font hors transaction : un gros fichier ne bloque pas la base. */
@Service
class DocumentImporter {

    private static final int MAX_TITLE = 200;
    private static final int MAX_NAME = 255;

    private final FileStorage storage;
    private final FileInspector inspector;
    private final DocumentCatalog catalog;
    private final TransactionTemplate transaction;

    DocumentImporter(FileStorage storage, FileInspector inspector, DocumentCatalog catalog,
            TransactionTemplate transaction) {
        this.storage = storage;
        this.inspector = inspector;
        this.catalog = catalog;
        this.transaction = transaction;
    }

    DocumentView importFile(UUID courseId, DocumentRole role, String submittedName, InputStream content)
            throws IOException {
        String name = cleanName(submittedName);
        FileStorage.Received received = storage.receive(content);
        try {
            catalog.requireNew(courseId, received.sha256());
            FileInspector.Result inspection = inspector.inspect(received.path(), name);
            UUID documentId = transaction.execute(status -> {
                DocumentVersion version = catalog.add(courseId, titleOf(name), role, name, received, inspection);
                try {
                    // Dernière étape avant la validation : si elle échoue, rien n'est enregistré en base.
                    storage.keep(received, version.getId());
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
                return version.getDocumentId();
            });
            return catalog.get(documentId);
        } finally {
            storage.discard(received);
        }
    }

    /** Garde le nom sans chemin ni caractère de contrôle. Il ne sert qu'à l'affichage et au téléchargement. */
    static String cleanName(String submitted) {
        String name = submitted == null ? "" : submitted.replaceAll("\\p{Cntrl}", "");
        name = name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1).strip();
        if (name.isEmpty()) {
            return "document";
        }
        return name.length() <= MAX_NAME ? name : name.substring(name.length() - MAX_NAME);
    }

    static String titleOf(String name) {
        int dot = name.lastIndexOf('.');
        String title = (dot > 0 ? name.substring(0, dot) : name).replace('_', ' ').replaceAll("\\s+", " ").strip();
        if (title.isEmpty()) {
            return name;
        }
        return title.length() <= MAX_TITLE ? title : title.substring(0, MAX_TITLE).strip();
    }
}
