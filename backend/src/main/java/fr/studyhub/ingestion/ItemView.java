package fr.studyhub.ingestion;

import java.util.UUID;

/** {@code edited} : le texte n'est plus une copie exacte du document. */
record ItemView(UUID id, ItemType type, String title, String content, int pageStart, int pageEnd, Status status,
        Origin origin, boolean edited) {

    enum Status {
        PROPOSED, VALIDATED, REJECTED
    }

    enum Origin {
        RULE, AI, USER
    }
}
