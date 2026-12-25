ALTER TABLE course ADD CONSTRAINT course_id_owner_key UNIQUE (id, owner_id);

CREATE TABLE course_note (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL,
    course_id  uuid         NOT NULL,
    title      varchar(200) NOT NULL DEFAULT '',
    content    text         NOT NULL DEFAULT '',
    -- Refuse d'écraser une note modifiée entre-temps dans un autre onglet.
    version    integer      NOT NULL,
    created_at timestamptz  NOT NULL,
    updated_at timestamptz  NOT NULL,
    CONSTRAINT note_course_fk FOREIGN KEY (course_id, owner_id) REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX course_note_course_idx ON course_note (course_id, created_at);

CREATE TABLE document (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL,
    course_id  uuid         NOT NULL,
    title      varchar(200) NOT NULL CHECK (btrim(title) <> ''),
    role       varchar(20)  NOT NULL CHECK (role IN ('COURS', 'TD', 'TP', 'CORRECTION', 'ANNALE', 'ANNEXE')),
    created_at timestamptz  NOT NULL,
    updated_at timestamptz  NOT NULL,
    UNIQUE (id, owner_id),
    CONSTRAINT document_course_fk FOREIGN KEY (course_id, owner_id) REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX document_course_idx ON document (course_id);

-- Le fichier d'un document. L'identifiant sert aussi de nom de fichier sur le disque.
CREATE TABLE document_version (
    id            uuid PRIMARY KEY,
    owner_id      uuid         NOT NULL,
    document_id   uuid         NOT NULL,
    number        integer      NOT NULL,
    original_name varchar(255) NOT NULL,
    format        varchar(10)  NOT NULL CHECK (format IN ('PDF', 'DOCX', 'PPTX', 'TXT', 'MARKDOWN')),
    size_bytes    bigint       NOT NULL,
    sha256        char(64)     NOT NULL,
    -- Nul si le format n'a pas de pages, ou si le PDF n'a pas pu être analysé.
    page_count    integer,
    created_at    timestamptz  NOT NULL,
    UNIQUE (document_id, number),
    CONSTRAINT version_document_fk FOREIGN KEY (document_id, owner_id) REFERENCES document (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX document_version_sha_idx ON document_version (owner_id, sha256);

-- Fichiers à effacer du disque. Le déclencheur couvre aussi les suppressions en cascade
-- (matière, cours) : aucun fichier ne reste orphelin, et aucun n'est effacé si la transaction échoue.
CREATE TABLE file_to_delete (
    version_id uuid PRIMARY KEY,
    deleted_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION remember_file_to_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO file_to_delete (version_id) VALUES (OLD.id) ON CONFLICT DO NOTHING;
    RETURN OLD;
END $$;

CREATE TRIGGER document_version_deleted AFTER DELETE ON document_version
    FOR EACH ROW EXECUTE FUNCTION remember_file_to_delete();
