package fr.studyhub.document;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.zip.ZipFile;

import fr.studyhub.shared.UnusableFileException;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** Détermine le vrai format d'un fichier d'après son contenu. L'extension seule ne suffit jamais. */
@Component
public class FileInspector {

    /** {@code pageCount} est nul si le format n'a pas de pages ou si elles n'ont pas pu être comptées. */
    public record Result(DocumentFormat format, Integer pageCount) {
    }

    private static final Logger log = LoggerFactory.getLogger(FileInspector.class);
    private static final int MAX_TEXT_BYTES = 5 * 1024 * 1024;

    public Result inspect(Path file, String originalName) throws IOException {
        if (Files.size(file) == 0) {
            throw new UnusableFileException("Ce fichier est vide.");
        }
        byte[] start = readStart(file);
        // La norme tolère quelques octets avant l'en-tête, et de vrais PDF en ont.
        if (new String(start, StandardCharsets.ISO_8859_1).contains("%PDF-")) {
            return new Result(DocumentFormat.PDF, countPages(file));
        }
        if (start.length > 1 && start[0] == 'P' && start[1] == 'K') {
            return new Result(officeFormat(file), null);
        }
        return new Result(textFormat(file, originalName), null);
    }

    private static byte[] readStart(Path file) throws IOException {
        try (InputStream in = Files.newInputStream(file)) {
            return in.readNBytes(1024);
        }
    }

    private static Integer countPages(Path file) {
        try (var pdf = Loader.loadPDF(file.toFile())) {
            return pdf.getNumberOfPages();
        } catch (InvalidPasswordException e) {
            throw new UnusableFileException(
                    "Ce PDF est protégé par un mot de passe. Enregistre une copie sans protection, puis importe-la.");
        } catch (IOException | RuntimeException e) {
            // Le document reste importé et téléchargeable : un lecteur plus tolérant peut savoir l'ouvrir.
            log.warn("PDF importé sans nombre de pages : {}", e.toString());
            return null;
        }
    }

    private static DocumentFormat officeFormat(Path file) {
        // Seule la table du ZIP est lue, rien n'est décompressé.
        try (ZipFile zip = new ZipFile(file.toFile())) {
            if (zip.getEntry("word/document.xml") != null) {
                return DocumentFormat.DOCX;
            }
            if (zip.getEntry("ppt/presentation.xml") != null) {
                return DocumentFormat.PPTX;
            }
        } catch (IOException e) {
            throw new UnusableFileException("Ce fichier est endommagé.");
        }
        throw unsupported();
    }

    private static DocumentFormat textFormat(Path file, String originalName) throws IOException {
        String name = originalName.toLowerCase(Locale.ROOT);
        boolean markdown = name.endsWith(".md") || name.endsWith(".markdown");
        if (!markdown && !name.endsWith(".txt")) {
            throw unsupported();
        }
        if (Files.size(file) > MAX_TEXT_BYTES) {
            throw new UnusableFileException("Ce fichier texte dépasse 5 Mo.");
        }
        for (byte b : Files.readAllBytes(file)) {
            if (b == 0) {
                throw new UnusableFileException("Ce fichier n'est pas un texte lisible.");
            }
        }
        return markdown ? DocumentFormat.MARKDOWN : DocumentFormat.TXT;
    }

    private static UnusableFileException unsupported() {
        return new UnusableFileException("Format non pris en charge. Importe un PDF, DOCX, PPTX, TXT ou Markdown.");
    }
}
