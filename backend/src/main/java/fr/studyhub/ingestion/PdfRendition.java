package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

import fr.studyhub.document.DocumentFormat;
import fr.studyhub.document.FileStorage;

import org.springframework.stereotype.Component;

/**
 * PDF d'un document : l'original, ou la conversion d'un DOCX ou d'un PPTX. Les numéros de page cités s'y rapportent.
 */
@Component
class PdfRendition {

    private final FileStorage storage;
    private final AnalysisProperties properties;

    /** Une conversion à la fois : LibreOffice demande beaucoup de mémoire. */
    private final ReentrantLock turn = new ReentrantLock();

    PdfRendition(FileStorage storage, AnalysisProperties properties) {
        this.storage = storage;
        this.properties = properties;
    }

    /** Convertit le document s'il ne l'a pas encore été, ce qui peut prendre plusieurs secondes. */
    Path of(UUID versionId, DocumentFormat format) throws IOException, InterruptedException {
        if (format == DocumentFormat.PDF) {
            return storage.path(versionId);
        }
        if (format.isText()) {
            throw new IllegalArgumentException("Un document texte n'a pas de PDF");
        }
        Path converted = storage.convertedPath(versionId);
        if (!Files.exists(converted)) {
            convert(storage.path(versionId), format, converted);
        }
        return converted;
    }

    /** Fabrique {@code target}, sauf s'il existe déjà. */
    void convert(Path original, DocumentFormat format, Path target) throws IOException, InterruptedException {
        turn.lockInterruptibly();
        try {
            if (!Files.exists(target)) {
                run(original, format, target);
            }
        } finally {
            turn.unlock();
        }
    }

    private void run(Path original, DocumentFormat format, Path target) throws IOException, InterruptedException {
        try (Workspace workspace = Workspace.open()) {
            // L'extension aide LibreOffice à choisir son filtre.
            Path input = workspace.path().resolve("document." + (format == DocumentFormat.DOCX ? "docx" : "pptx"));
            Files.copy(original, input);
            ExternalTool.run(workspace.path(), properties.conversionLimit(), List.of("soffice", "--headless",
                    "--norestore", "-env:UserInstallation=" + workspace.path().resolve("profil").toUri(),
                    "--convert-to", "pdf", "--outdir", workspace.path().toString(), input.toString()));
            Path output = workspace.path().resolve("document.pdf");
            // LibreOffice peut finir sans erreur et sans rien produire.
            if (!Files.exists(output)) {
                throw new IOException("Conversion sans résultat");
            }
            // Copie puis déplacement : personne ne voit un PDF incomplet, même si les disques sont différents.
            Path partial = target.resolveSibling(target.getFileName() + ".tmp");
            Files.copy(output, partial, StandardCopyOption.REPLACE_EXISTING);
            Files.move(partial, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
