package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.file.Path;

import fr.studyhub.document.DocumentFormat;
import fr.studyhub.document.TextFile;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.io.IOUtils;
import org.springframework.stereotype.Component;

/** Lit le début d'un fichier qui n'est pas encore un document, pour savoir de quoi il parle. Rien n'est gardé. */
@Component
public class FileOpening {

    /** De quoi reconnaître un cours, sans remplir la mémoire du modèle. */
    public static final int MAX_LENGTH = 2000;
    private static final int MAX_PAGES = 5;

    private final PdfRendition rendition;
    private final OcrReader ocr;

    FileOpening(PdfRendition rendition, OcrReader ocr) {
        this.rendition = rendition;
        this.ocr = ocr;
    }

    /** Vide si rien n'est lisible. Une page scannée ou un fichier à convertir demande quelques secondes. */
    public String read(Path file, DocumentFormat format) throws IOException, InterruptedException {
        if (format.isText()) {
            return cut(PdfTextReader.cleanLines(TextFile.read(file)));
        }
        if (format == DocumentFormat.PDF) {
            return readPdf(file);
        }
        try (Workspace workspace = Workspace.open()) {
            Path pdf = workspace.path().resolve("debut.pdf");
            rendition.convert(file, format, pdf);
            return readPdf(pdf);
        }
    }

    private String readPdf(Path pdf) throws IOException, InterruptedException {
        StringBuilder text = new StringBuilder();
        boolean scanned = true;
        try (var document = Loader.loadPDF(pdf.toFile(), IOUtils.createTempFileOnlyStreamCache())) {
            PdfTextReader reader = new PdfTextReader();
            int last = Math.min(MAX_PAGES, document.getNumberOfPages());
            for (int number = 1; number <= last && text.length() < MAX_LENGTH; number++) {
                PageLines page = reader.read(document, number);
                scanned &= DocumentReader.needsOcr(page);
                text.append(page.text()).append("\n\n");
            }
        }
        // Que des images ou des pages presque vides : la première page porte d'habitude le titre.
        return cut(scanned ? ocr.read(pdf, 1).text() + "\n\n" + text : text.toString());
    }

    private static String cut(String text) {
        String clean = text.strip();
        return clean.length() <= MAX_LENGTH ? clean : clean.substring(0, MAX_LENGTH).strip();
    }
}
