ALTER TABLE document_version ADD CONSTRAINT document_version_id_owner_key UNIQUE (id, owner_id);

-- Analyse d'un fichier. Sans ligne ici, le fichier attend son analyse.
CREATE TABLE document_analysis (
    version_id   uuid PRIMARY KEY,
    owner_id     uuid        NOT NULL,
    state        varchar(20) NOT NULL
                 CHECK (state IN ('PENDING', 'RUNNING', 'TO_REVIEW', 'VALIDATED', 'FAILED')),
    -- Désigne l'essai en cours : un essai périmé ne peut plus rien enregistrer.
    run_id       uuid,
    attempts     integer     NOT NULL DEFAULT 0,
    step         varchar(20) CHECK (step IN ('CONVERSION', 'TEXT', 'OCR')),
    step_done    integer     NOT NULL DEFAULT 0,
    step_total   integer     NOT NULL DEFAULT 0,
    error        text,
    -- Augmente quand le texte ou le plan change.
    revision     integer     NOT NULL DEFAULT 0,
    updated_at   timestamptz NOT NULL,
    validated_at timestamptz,
    CONSTRAINT analysis_version_fk FOREIGN KEY (version_id, owner_id)
        REFERENCES document_version (id, owner_id) ON DELETE CASCADE
);

CREATE TABLE document_page (
    version_id uuid    NOT NULL,
    owner_id   uuid    NOT NULL,
    number     integer NOT NULL CHECK (number > 0),
    content    text    NOT NULL,
    -- Texte lu sur une image de la page.
    ocr        boolean NOT NULL DEFAULT false,
    -- Corrigé à la main.
    edited     boolean NOT NULL DEFAULT false,
    PRIMARY KEY (version_id, number),
    CONSTRAINT page_version_fk FOREIGN KEY (version_id, owner_id)
        REFERENCES document_version (id, owner_id) ON DELETE CASCADE
);

-- Plan du document, dans l'ordre.
CREATE TABLE document_section (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL,
    version_id uuid         NOT NULL,
    position   integer      NOT NULL,
    level      integer      NOT NULL CHECK (level BETWEEN 1 AND 4),
    title      varchar(300) NOT NULL CHECK (btrim(title) <> ''),
    page       integer      NOT NULL CHECK (page > 0),
    UNIQUE (version_id, position),
    CONSTRAINT section_version_fk FOREIGN KEY (version_id, owner_id)
        REFERENCES document_version (id, owner_id) ON DELETE CASCADE
);

-- Définitions, théorèmes, exercices... repérés dans un document.
CREATE TABLE extracted_item (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL,
    version_id uuid         NOT NULL,
    type       varchar(20)  NOT NULL
               CHECK (type IN ('DEFINITION', 'PROPERTY', 'THEOREM', 'METHOD', 'EXAMPLE', 'EXERCISE')),
    title      varchar(300) NOT NULL CHECK (btrim(title) <> ''),
    content    text         NOT NULL CHECK (btrim(content) <> ''),
    page_start integer      NOT NULL CHECK (page_start > 0),
    page_end   integer      NOT NULL,
    status     varchar(20)  NOT NULL CHECK (status IN ('PROPOSED', 'VALIDATED', 'REJECTED')),
    -- RULE : repéré par son intitulé. AI : repéré par un modèle. USER : ajouté à la main.
    origin     varchar(10)  NOT NULL CHECK (origin IN ('RULE', 'AI', 'USER')),
    -- Vrai si le texte n'est plus une copie exacte du document.
    edited     boolean      NOT NULL DEFAULT false,
    created_at timestamptz  NOT NULL,
    CHECK (page_end >= page_start),
    CONSTRAINT item_version_fk FOREIGN KEY (version_id, owner_id)
        REFERENCES document_version (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX extracted_item_version_idx ON extracted_item (version_id, page_start);
