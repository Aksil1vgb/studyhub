package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.springframework.stereotype.Component;

/** Lit le texte d'une page scannée : Poppler la dessine, Tesseract la lit en français et en anglais. */
@Component
class OcrReader {

    private final AnalysisProperties properties;

    OcrReader(AnalysisProperties properties) {
        this.properties = properties;
    }

    PageLines read(Path pdf, int page) throws IOException, InterruptedException {
        try (Workspace workspace = Workspace.open()) {
            String number = String.valueOf(page);
            // 300 points par pouce, la définition conseillée par Tesseract.
            ExternalTool.run(workspace.path(), properties.pageLimit(), List.of("pdftoppm", "-f", number, "-l", number,
                    "-r", "300", "-gray", "-png", "-singlefile", pdf.toAbsolutePath().toString(), "page"));
            // Le mode 1 redresse aussi une page tournée.
            ExternalTool.run(workspace.path(), properties.pageLimit(),
                    List.of("tesseract", "page.png", "texte", "-l", "fra+eng", "--psm", "1"));
            String text = Files.readString(workspace.path().resolve("texte.txt"), StandardCharsets.UTF_8);
            return PageLines.ofText(page, PdfTextReader.cleanLines(text), true);
        }
    }
}
