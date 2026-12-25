CREATE TABLE quiz_question (
    id        uuid PRIMARY KEY,
    owner_id  uuid        NOT NULL,
    level     varchar(20) NOT NULL CHECK (level IN ('KNOWLEDGE', 'UNDERSTANDING', 'APPLICATION', 'REASONING')),
    statement text        NOT NULL CHECK (btrim(statement) <> ''),
    -- [{"text", "correct", "explanation"}], toujours lus et écrits avec la question.
    choices   jsonb       NOT NULL CHECK (jsonb_typeof(choices) = 'array'),
    -- Écartée : plus posée, et plus proposée par un modèle.
    discarded boolean     NOT NULL DEFAULT false,
    UNIQUE (id, owner_id),
    CONSTRAINT quiz_question_resource_fk FOREIGN KEY (id, owner_id)
        REFERENCES learning_resource (id, owner_id) ON DELETE CASCADE
);

CREATE TABLE quiz_attempt (
    id          uuid PRIMARY KEY,
    owner_id    uuid        NOT NULL,
    course_id   uuid        NOT NULL,
    -- Correction après chaque réponse, sinon à la fin.
    immediate   boolean     NOT NULL,
    started_at  timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    UNIQUE (id, owner_id),
    CONSTRAINT quiz_attempt_course_fk FOREIGN KEY (course_id, owner_id)
        REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX quiz_attempt_course_idx ON quiz_attempt (course_id, started_at);

CREATE TABLE quiz_answer (
    attempt_id  uuid    NOT NULL,
    owner_id    uuid    NOT NULL,
    number      integer NOT NULL CHECK (number > 0),
    question_id uuid,
    -- Question telle qu'elle a été posée, choix dans l'ordre affiché : la modifier ne change pas un ancien résultat.
    content     jsonb   NOT NULL,
    -- Rangs des choix cochés, à partir de 0. Nul sans réponse.
    chosen      integer[],
    -- Nul tant que la réponse n'est pas corrigée.
    correct     boolean,
    answered_at timestamptz,
    PRIMARY KEY (attempt_id, number),
    CONSTRAINT quiz_answer_attempt_fk FOREIGN KEY (attempt_id, owner_id)
        REFERENCES quiz_attempt (id, owner_id) ON DELETE CASCADE,
    CONSTRAINT quiz_answer_question_fk FOREIGN KEY (question_id, owner_id)
        REFERENCES quiz_question (id, owner_id) ON DELETE SET NULL (question_id)
);
CREATE INDEX quiz_answer_question_idx ON quiz_answer (question_id, answered_at);
