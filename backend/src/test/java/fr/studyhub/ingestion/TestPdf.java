package fr.studyhub.ingestion;

import java.awt.Color;
import java.awt.Font;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;

/** Fabrique de petits PDF. Une ligne commençant par « # » est un grand titre, « ## » un titre plus petit. */
public final class TestPdf {

    private TestPdf() {
    }

    public static byte[] of(String... pages) throws IOException {
        try (var pdf = new PDDocument(); var out = new ByteArrayOutputStream()) {
            for (String text : pages) {
                PDPage page = new PDPage(PDRectangle.A4);
                pdf.addPage(page);
                try (var content = new PDPageContentStream(pdf, page)) {
                    float y = 780;
                    for (String line : text.lines().toList()) {
                        int size = line.startsWith("## ") ? 14 : line.startsWith("# ") ? 18 : 11;
                        if (!line.isBlank()) {
                            content.beginText();
                            content.setFont(new PDType1Font(size > 11 ? FontName.HELVETICA_BOLD : FontName.HELVETICA), size);
                            content.newLineAtOffset(60, y);
                            content.showText(line.replaceFirst("^#+ ", ""));
                            content.endText();
                        }
                        y -= size + 3;
                    }
                }
            }
            pdf.save(out);
            return out.toByteArray();
        }
    }

    /** Pages scannées : une image, sans aucun texte. */
    public static byte[] scan(String... pages) throws IOException {
        try (var pdf = new PDDocument(); var out = new ByteArrayOutputStream()) {
            for (String text : pages) {
                var image = new BufferedImage(1240, 1754, BufferedImage.TYPE_BYTE_GRAY);
                var graphics = image.createGraphics();
                graphics.setColor(Color.WHITE);
                graphics.fillRect(0, 0, image.getWidth(), image.getHeight());
                graphics.setColor(Color.BLACK);
                graphics.setFont(new Font(Font.SERIF, Font.PLAIN, 30));
                int y = 200;
                for (String line : text.lines().toList()) {
                    graphics.drawString(line, 120, y);
                    y += 45;
                }
                graphics.dispose();
                PDPage page = new PDPage(PDRectangle.A4);
                pdf.addPage(page);
                try (var content = new PDPageContentStream(pdf, page)) {
                    content.drawImage(LosslessFactory.createFromImage(pdf, image), 0, 0, page.getMediaBox().getWidth(),
                            page.getMediaBox().getHeight());
                }
            }
            pdf.save(out);
            return out.toByteArray();
        }
    }
}
