package fr.studyhub.ingestion;

import java.io.IOException;
import java.io.StringWriter;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.pdfbox.text.TextPosition;

/**
 * Lit le texte d'un PDF dans l'ordre où il a été écrit. LaTeX, Word et LibreOffice suivent l'ordre de lecture, même
 * sur deux colonnes, alors qu'un tri par position mélangerait les colonnes.
 */
final class PdfTextReader extends PDFTextStripper {

    /** Au-delà de cette distance, en hauteurs de caractère, une ligne commence un nouveau paragraphe. */
    private static final float PARAGRAPH_GAP = 1.75f;

    /** Vieux PDF LaTeX : l'accent est un caractère séparé, « ´e » pour « é ». */
    private static final Pattern LOOSE_ACCENT = Pattern.compile("([´¨ˆ¸`])[ ]?([a-zA-Zı])");

    private final List<PageLines.Line> lines = new ArrayList<>();
    private final StringBuilder current = new StringBuilder();
    private float size;
    private int letters;
    private int boldLetters;
    private float baseline;
    private float previousBaseline = Float.NaN;

    PageLines read(PDDocument document, int number) throws IOException {
        lines.clear();
        previousBaseline = Float.NaN;
        setStartPage(number);
        setEndPage(number);
        writeText(document, new StringWriter());
        endLine();
        return new PageLines(number, List.copyOf(lines), false);
    }

    @Override
    protected void writeString(String text, List<TextPosition> positions) {
        current.append(text);
        for (TextPosition position : positions) {
            if (position.getUnicode() == null || position.getUnicode().isBlank()) {
                continue;
            }
            letters++;
            if (isBold(position.getFont())) {
                boldLetters++;
            }
            if (position.getFontSizeInPt() > size) {
                size = position.getFontSizeInPt();
                baseline = position.getYDirAdj();
            }
        }
    }

    @Override
    protected void writeWordSeparator() {
        current.append(' ');
    }

    @Override
    protected void writeLineSeparator() {
        endLine();
    }

    private void endLine() {
        String text = clean(current.toString());
        if (!text.isEmpty()) {
            float gap = baseline - previousBaseline;
            if (!lines.isEmpty() && (gap < 0 || gap > PARAGRAPH_GAP * size)) {
                lines.add(PageLines.Line.EMPTY);
            }
            lines.add(new PageLines.Line(text, Math.round(size * 2) / 2f, boldLetters * 2 > letters));
            previousBaseline = baseline;
        }
        current.setLength(0);
        size = 0;
        letters = 0;
        boldLetters = 0;
    }

    private static boolean isBold(PDFont font) {
        String name = font == null || font.getName() == null ? "" : font.getName();
        // « CMBX » et « SFBX » sont les gras de LaTeX.
        return name.contains("Bold") || name.contains("bold") || name.contains("BX") || name.contains("Black");
    }

    /** Retire les caractères que PostgreSQL refuse et répare ligatures et accents. Garde les exposants. */
    static String clean(String text) {
        String result = text.replaceAll("[\\p{Cntrl}&&[^\t]]", "").replace("\uFB01", "fi").replace("\uFB02", "fl")
                .replace("\uFB00", "ff").replace("\uFB03", "ffi").replace("\uFB04", "ffl").replace('\u00A0', ' ');
        // Un accent grave seul est aussi un signe utilisé en programmation : il ne compte qu'avec un autre accent.
        if (result.matches(".*[´¨ˆ¸].*") || result.matches("(?s).*(^|\\s)`a(\\s.*|$)")) {
            result = LOOSE_ACCENT.matcher(result).replaceAll(match -> combine(match.group(1), match.group(2)));
        }
        return Normalizer.normalize(result, Normalizer.Form.NFC).replaceAll("[ \t]+", " ").strip();
    }

    /** Comme {@link #clean}, en gardant les lignes et au plus une ligne vide entre deux paragraphes. */
    static String cleanLines(String text) {
        return text.lines().map(PdfTextReader::clean).collect(Collectors.joining("\n")).replaceAll("\n{3,}", "\n\n").strip();
    }

    private static String combine(String accent, String letter) {
        String mark = switch (accent) {
            case "´" -> "\u0301";
            case "`" -> "\u0300";
            case "¨" -> "\u0308";
            case "ˆ" -> "\u0302";
            default -> "\u0327";
        };
        String combined = Normalizer.normalize((letter.equals("ı") ? "i" : letter) + mark, Normalizer.Form.NFC);
        return combined.length() == 1 ? combined : accent + letter;
    }
}
