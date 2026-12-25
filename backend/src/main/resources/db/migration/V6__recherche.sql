CREATE EXTENSION IF NOT EXISTS vector;

-- Index de recherche. Recalculable depuis document_page et document_section : absent des sauvegardes.
CREATE TABLE document_index (
    version_id uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL,
    -- Texte, titre et modèle utilisés. Si l'un change, le document est indexé à nouveau.
    revision   integer      NOT NULL,
    title      varchar(300) NOT NULL,
    model      varchar(200) NOT NULL,
    -- Non nul si ce document n'a pas pu être indexé.
    error      text,
    indexed_at timestamptz  NOT NULL,
    CONSTRAINT index_version_fk FOREIGN KEY (version_id, owner_id)
        REFERENCES document_version (id, owner_id) ON DELETE CASCADE
);

CREATE TABLE chunk (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL,
    version_id uuid         NOT NULL REFERENCES document_index (version_id) ON DELETE CASCADE,
    ordinal    integer      NOT NULL,
    page_start integer      NOT NULL,
    page_end   integer      NOT NULL,
    -- Titre du document, cherché avec le texte.
    title      varchar(300) NOT NULL,
    -- Chapitre et sous-chapitres, vide si le document n'a pas de plan.
    section    text         NOT NULL,
    content    text         NOT NULL,
    embedding  vector(1024) NOT NULL,
    search     tsvector GENERATED ALWAYS AS (to_tsvector('french', title || ' ' || section || ' ' || content)) STORED,
    UNIQUE (version_id, ordinal)
);
CREATE INDEX chunk_search_idx ON chunk USING gin (search);

-- DOCUMENTS : rédigée avec les passages fournis. GENERAL : avec les seules connaissances du modèle.
-- NOT_FOUND : la réponse n'est pas dans les documents.
ALTER TABLE conversation_message ADD COLUMN origin varchar(20) NOT NULL DEFAULT 'GENERAL'
    CHECK (origin IN ('DOCUMENTS', 'GENERAL', 'NOT_FOUND'));

-- Passages fournis au modèle pour une réponse. Copiés : la réponse reste vérifiable si le document change.
CREATE TABLE message_source (
    message_id  uuid         NOT NULL REFERENCES conversation_message (id) ON DELETE CASCADE,
    owner_id    uuid         NOT NULL,
    number      integer      NOT NULL CHECK (number > 0),
    -- Vrai si la réponse cite ce passage.
    cited       boolean      NOT NULL,
    document_id uuid,
    title       varchar(300) NOT NULL,
    section     text         NOT NULL,
    page_start  integer      NOT NULL,
    page_end    integer      NOT NULL,
    excerpt     text         NOT NULL,
    PRIMARY KEY (message_id, number),
    CONSTRAINT source_document_fk FOREIGN KEY (document_id, owner_id)
        REFERENCES document (id, owner_id) ON DELETE SET NULL (document_id)
);
CREATE INDEX message_source_document_idx ON message_source (document_id);
