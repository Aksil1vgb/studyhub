package fr.studyhub.ingestion;

/** {@code ocr} : texte lu sur une image. {@code edited} : corrigé à la main. */
public record PageView(int number, String content, boolean ocr, boolean edited) {
}
