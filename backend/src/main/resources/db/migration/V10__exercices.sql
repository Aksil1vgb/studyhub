CREATE TABLE exercise (
    id           uuid PRIMARY KEY,
    owner_id     uuid         NOT NULL,
    title        varchar(300) NOT NULL CHECK (btrim(title) <> ''),
    statement    text         NOT NULL CHECK (btrim(statement) <> ''),
    difficulty   varchar(10)  CHECK (difficulty IN ('EASY', 'MEDIUM', 'HARD')),
    notions      text[]       NOT NULL DEFAULT '{}',
    -- Aides, vides tant qu'elles ne sont pas rédigées.
    hint         text         NOT NULL DEFAULT '',
    method       text         NOT NULL DEFAULT '',
    solution     text         NOT NULL DEFAULT '',
    mistakes     text         NOT NULL DEFAULT '',
    -- Qui a rédigé ces aides. Nul s'il n'y en a pas.
    guide_origin varchar(10)  CHECK (guide_origin IN ('AI', 'USER')),
    -- La correction retrouvée n'était pas la bonne : ne plus la chercher.
    correction_refused boolean NOT NULL DEFAULT false,
    -- Écarté : plus proposé, et pas récupéré à nouveau.
    discarded    boolean      NOT NULL DEFAULT false,
    UNIQUE (id, owner_id),
    CONSTRAINT exercise_resource_fk FOREIGN KEY (id, owner_id)
        REFERENCES learning_resource (id, owner_id) ON DELETE CASCADE
);

-- Correction de l'enseignant, recopiée d'un document.
CREATE TABLE exercise_correction (
    exercise_id uuid PRIMARY KEY,
    owner_id    uuid         NOT NULL,
    document_id uuid,
    title       varchar(300) NOT NULL,
    section     text         NOT NULL,
    page_start  integer      NOT NULL,
    page_end    integer      NOT NULL,
    excerpt     text         NOT NULL,
    CONSTRAINT exercise_correction_exercise_fk FOREIGN KEY (exercise_id, owner_id)
        REFERENCES exercise (id, owner_id) ON DELETE CASCADE,
    CONSTRAINT exercise_correction_document_fk FOREIGN KEY (document_id, owner_id)
        REFERENCES document (id, owner_id) ON DELETE SET NULL (document_id)
);
CREATE INDEX exercise_correction_document_idx ON exercise_correction (document_id);

CREATE TABLE exercise_attempt (
    id          uuid PRIMARY KEY,
    owner_id    uuid        NOT NULL,
    exercise_id uuid        NOT NULL,
    answer      text        NOT NULL DEFAULT '',
    hint_seen   boolean     NOT NULL DEFAULT false,
    -- Dernier avis d'un modèle sur la réponse : {"right", "wrong", "advice"}.
    review      jsonb,
    started_at  timestamptz NOT NULL DEFAULT now(),
    -- Correction affichée : la réponse ne change plus.
    revealed_at timestamptz,
    -- Jugé par la personne, après avoir comparé avec la correction.
    result      varchar(10) CHECK (result IN ('SOLVED', 'PARTLY', 'FAILED')),
    finished_at timestamptz,
    CHECK ((result IS NULL) = (finished_at IS NULL)),
    CHECK (result IS NULL OR revealed_at IS NOT NULL),
    CONSTRAINT exercise_attempt_exercise_fk FOREIGN KEY (exercise_id, owner_id)
        REFERENCES exercise (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX exercise_attempt_exercise_idx ON exercise_attempt (exercise_id, started_at);
-- Un seul essai en cours par exercice.
CREATE UNIQUE INDEX exercise_attempt_open_idx ON exercise_attempt (exercise_id) WHERE finished_at IS NULL;
