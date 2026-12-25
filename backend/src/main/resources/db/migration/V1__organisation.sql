CREATE TABLE app_user (
    id            uuid PRIMARY KEY,
    username      varchar(50)  NOT NULL,
    password_hash varchar(200) NOT NULL,
    created_at    timestamptz  NOT NULL
);
CREATE UNIQUE INDEX app_user_username_key ON app_user (lower(username));

CREATE TABLE subject (
    id          uuid PRIMARY KEY,
    owner_id    uuid         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    name        varchar(120) NOT NULL CHECK (btrim(name) <> ''),
    description varchar(2000) NOT NULL DEFAULT '',
    color       varchar(20)  NOT NULL,
    icon        varchar(40)  NOT NULL,
    position    integer      NOT NULL,
    archived_at timestamptz,
    created_at  timestamptz  NOT NULL,
    updated_at  timestamptz  NOT NULL,
    -- Cible des clés étrangères composites : chapitres et cours ont le propriétaire de leur matière.
    UNIQUE (id, owner_id)
);
CREATE INDEX subject_owner_position_idx ON subject (owner_id, position);

CREATE TABLE chapter (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL,
    subject_id uuid         NOT NULL,
    title      varchar(200) NOT NULL CHECK (btrim(title) <> ''),
    position   integer      NOT NULL,
    created_at timestamptz  NOT NULL,
    updated_at timestamptz  NOT NULL,
    -- Cible de la clé étrangère composite de course.
    UNIQUE (id, subject_id),
    CONSTRAINT chapter_subject_fk FOREIGN KEY (subject_id, owner_id)
        REFERENCES subject (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX chapter_subject_position_idx ON chapter (subject_id, position);

CREATE TABLE course (
    id          uuid PRIMARY KEY,
    owner_id    uuid         NOT NULL,
    subject_id  uuid         NOT NULL,
    chapter_id  uuid,
    title       varchar(200) NOT NULL CHECK (btrim(title) <> ''),
    description varchar(4000) NOT NULL DEFAULT '',
    position    integer      NOT NULL,
    created_at  timestamptz  NOT NULL,
    updated_at  timestamptz  NOT NULL,
    CONSTRAINT course_subject_fk FOREIGN KEY (subject_id, owner_id)
        REFERENCES subject (id, owner_id) ON DELETE CASCADE,
    -- Un cours ne peut appartenir qu'à un chapitre de sa propre matière.
    -- Supprimer un chapitre conserve ses cours, qui deviennent « sans chapitre ».
    CONSTRAINT course_chapter_fk FOREIGN KEY (chapter_id, subject_id)
        REFERENCES chapter (id, subject_id) ON DELETE SET NULL (chapter_id)
);
CREATE INDEX course_subject_position_idx ON course (subject_id, chapter_id, position);
