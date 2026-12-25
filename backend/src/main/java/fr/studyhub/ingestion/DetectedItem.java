package fr.studyhub.ingestion;

/** Passage repéré. {@code content} est une copie exacte du texte de ses pages. */
record DetectedItem(ItemType type, String title, String content, int pageStart, int pageEnd) {

    static final int MAX_TITLE = 300;

    DetectedItem {
        title = title.length() <= MAX_TITLE ? title : title.substring(0, MAX_TITLE - 1).strip() + "…";
    }
}
