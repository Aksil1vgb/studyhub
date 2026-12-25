package fr.studyhub.ingestion;

import java.util.List;
import java.util.stream.Collectors;

/** Texte d'une page, ligne par ligne, avec ce qui aide à reconnaître un titre. */
record PageLines(int number, List<Line> lines, boolean ocr) {

    /** {@code size} vaut 0 si la taille des caractères est inconnue. Une ligne vide sépare deux paragraphes. */
    record Line(String text, float size, boolean bold) {

        static final Line EMPTY = new Line("", 0, false);

        boolean isEmpty() {
            return text.isEmpty();
        }
    }

    static PageLines ofText(int number, String text, boolean ocr) {
        return new PageLines(number, text.lines().map(line -> new Line(line.stripTrailing(), 0, false)).toList(), ocr);
    }

    String text() {
        return join(lines);
    }

    static String join(List<Line> lines) {
        return lines.stream().map(Line::text).collect(Collectors.joining("\n")).strip();
    }

    /** Lettres et chiffres lisibles. */
    long usefulCharacters() {
        return lines.stream().flatMapToInt(line -> line.text().codePoints()).filter(Character::isLetterOrDigit).count();
    }
}
