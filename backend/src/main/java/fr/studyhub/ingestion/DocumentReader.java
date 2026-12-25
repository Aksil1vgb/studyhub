package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import fr.studyhub.document.DocumentFormat;
import fr.studyhub.document.FileStorage;
import fr.studyhub.document.TextFile;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.io.IOUtils;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.springframework.stereotype.Component;

/** Lit un document entier : texte de chaque page, plan et passages repérés. Aucun modèle d'IA n'intervient. */
@Component
class DocumentReader {

    /** En dessous, la page est peut-être une image. */
    static final int MIN_USEFUL_CHARACTERS = 50;

    record Reading(List<PageLines> pages, List<Section> sections, List<DetectedItem> items) {
    }

    interface Progress {

        void step(AnalysisStep step, int done, int total);

        /** Une page scannée est lente à lire : elle est gardée aussitôt, pour ne pas recommencer après un arrêt. */
        void ocrPage(PageLines page);
    }

    private final FileStorage storage;
    private final PdfRendition rendition;
    private final OcrReader ocr;

    DocumentReader(FileStorage storage, PdfRendition rendition, OcrReader ocr) {
        this.storage = storage;
        this.rendition = rendition;
        this.ocr = ocr;
    }

    /** {@code known} : pages déjà lues par OCR lors d'un essai interrompu. */
    Reading read(UUID versionId, DocumentFormat format, Map<Integer, PageLines> known, Progress progress)
            throws IOException, InterruptedException {
        if (format.isText()) {
            PageLines page = PageLines.ofText(1, TextFile.read(storage.path(versionId)), false);
            List<PageLines> pages = List.of(page);
            List<Section> sections = format == DocumentFormat.MARKDOWN ? OutlineDetector.markdown(page)
                    : OutlineDetector.detect(pages);
            return new Reading(pages, sections, ItemDetector.detect(pages, sections));
        }
        if (format != DocumentFormat.PDF) {
            progress.step(AnalysisStep.CONVERSION, 0, 1);
        }
        return readPdf(rendition.of(versionId, format), format, known, progress);
    }

    private Reading readPdf(Path pdf, DocumentFormat format, Map<Integer, PageLines> known, Progress progress)
            throws IOException, InterruptedException {
        List<PageLines> pages = new ArrayList<>();
        List<Section> bookmarks;
        // Un gros PDF passe par un fichier provisoire plutôt que par la mémoire.
        try (PDDocument document = Loader.loadPDF(pdf.toFile(), IOUtils.createTempFileOnlyStreamCache())) {
            int total = document.getNumberOfPages();
            PdfTextReader reader = new PdfTextReader();
            for (int number = 1; number <= total; number++) {
                progress.step(AnalysisStep.TEXT, number - 1, total);
                pages.add(reader.read(document, number));
            }
            // Les signets d'une présentation s'appellent « Diapo 1 », « Diapo 2 » : ils n'apprennent rien.
            bookmarks = format == DocumentFormat.PPTX ? List.of() : OutlineDetector.bookmarks(document);
        }
        readImages(pdf, pages, known, progress);
        List<PageLines> clean = PageCleaner.withoutRunningTitles(pages);
        List<Section> sections = bookmarks.size() > 1 ? bookmarks : OutlineDetector.detect(clean);
        return new Reading(clean, sections, ItemDetector.detect(clean, sections));
    }

    private void readImages(Path pdf, List<PageLines> pages, Map<Integer, PageLines> known, Progress progress)
            throws IOException, InterruptedException {
        List<Integer> candidates = new ArrayList<>();
        for (int i = 0; i < pages.size(); i++) {
            if (needsOcr(pages.get(i))) {
                candidates.add(i);
            }
        }
        for (int done = 0; done < candidates.size(); done++) {
            progress.step(AnalysisStep.OCR, done, candidates.size());
            int index = candidates.get(done);
            PageLines read = known.get(index + 1);
            if (read == null) {
                read = ocr.read(pdf, index + 1);
                progress.ocrPage(read);
            }
            // Une page de titre courte garde son texte d'origine, plus sûr, si l'image n'apporte rien.
            if (isUnreadable(pages.get(index)) || read.usefulCharacters() > pages.get(index).usefulCharacters() + 20) {
                pages.set(index, read);
            }
        }
    }

    static boolean needsOcr(PageLines page) {
        return page.usefulCharacters() < MIN_USEFUL_CHARACTERS || isUnreadable(page);
    }

    /** Certaines polices n'indiquent pas à quelles lettres correspondent leurs dessins : le texte est illisible. */
    private static boolean isUnreadable(PageLines page) {
        String text = page.text();
        long unknown = text.codePoints().filter(c -> c == 0xFFFD || Character.getType(c) == Character.PRIVATE_USE).count();
        return unknown * 5 > text.length() && unknown > 10;
    }
}
