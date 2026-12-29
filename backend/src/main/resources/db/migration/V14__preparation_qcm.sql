-- Cours dont les QCM se préparent l'un après l'autre. Dans la base : un redémarrage ne vide pas la file.
CREATE TABLE quiz_preparation (
    course_id   uuid PRIMARY KEY,
    owner_id    uuid        NOT NULL,
    position    bigint      NOT NULL,
    state       varchar(10) NOT NULL CHECK (state IN ('WAITING', 'RUNNING', 'DONE', 'STOPPED', 'FAILED')),
    -- Essais commencés. Une attente, par exemple Ollama arrêté, ne compte pas.
    attempts    integer     NOT NULL DEFAULT 0,
    -- Pages que le modèle n'a pas su lire.
    skipped     integer     NOT NULL DEFAULT 0,
    -- Raison de l'attente ou de l'échec, affichée telle quelle.
    message     text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT quiz_preparation_course_fk FOREIGN KEY (course_id, owner_id)
        REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX quiz_preparation_state_idx ON quiz_preparation (state, position);
