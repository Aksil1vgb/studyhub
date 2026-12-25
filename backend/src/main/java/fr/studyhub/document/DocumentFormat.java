package fr.studyhub.document;

import org.springframework.http.MediaType;

public enum DocumentFormat {

    PDF(MediaType.APPLICATION_PDF_VALUE),
    DOCX("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    PPTX("application/vnd.openxmlformats-officedocument.presentationml.presentation"),
    TXT(MediaType.TEXT_PLAIN_VALUE),
    MARKDOWN("text/markdown");

    private final String mediaType;

    DocumentFormat(String mediaType) {
        this.mediaType = mediaType;
    }

    String mediaType() {
        return mediaType;
    }

    public boolean isText() {
        return this == TXT || this == MARKDOWN;
    }
}
