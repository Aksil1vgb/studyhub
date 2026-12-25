CREATE TABLE exam (
    id          uuid PRIMARY KEY,
    owner_id    uuid         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    title       varchar(200) NOT NULL CHECK (btrim(title) <> ''),
    minutes     integer      NOT NULL CHECK (minutes BETWEEN 1 AND 600),
    started_at  timestamptz  NOT NULL,
    finished_at timestamptz,
    UNIQUE (id, owner_id)
);
CREATE INDEX exam_owner_idx ON exam (owner_id, started_at);
-- Un seul examen en cours : le chronomètre ne s'arrête pas.
CREATE UNIQUE INDEX exam_open_idx ON exam (owner_id) WHERE finished_at IS NULL;

CREATE TABLE exam_item (
    exam_id     uuid    NOT NULL,
    owner_id    uuid    NOT NULL,
    number      integer NOT NULL CHECK (number > 0),
    kind        varchar(10) NOT NULL CHECK (kind IN ('QUESTION', 'EXERCISE')),
    course_id   uuid,
    question_id uuid,
    exercise_id uuid,
    -- Titre du cours, question ou exercice avec sa correction, tels qu'ils étaient au début de l'examen.
    course      text    NOT NULL,
    content     jsonb   NOT NULL,
    -- Rangs des choix cochés d'une question, à partir de 0. Nul sans réponse.
    chosen      integer[],
    -- Réponse rédigée d'un exercice.
    answer      text    NOT NULL DEFAULT '',
    -- 1 juste, 0,5 en partie, 0 faux. Nul tant que la réponse n'est pas évaluée.
    score       double precision CHECK (score IN (0, 0.5, 1)),
    evaluated_at timestamptz,
    PRIMARY KEY (exam_id, number),
    CHECK ((score IS NULL) = (evaluated_at IS NULL)),
    CONSTRAINT exam_item_exam_fk FOREIGN KEY (exam_id, owner_id) REFERENCES exam (id, owner_id) ON DELETE CASCADE,
    CONSTRAINT exam_item_course_fk FOREIGN KEY (course_id, owner_id)
        REFERENCES course (id, owner_id) ON DELETE SET NULL (course_id),
    CONSTRAINT exam_item_question_fk FOREIGN KEY (question_id, owner_id)
        REFERENCES quiz_question (id, owner_id) ON DELETE SET NULL (question_id),
    CONSTRAINT exam_item_exercise_fk FOREIGN KEY (exercise_id, owner_id)
        REFERENCES exercise (id, owner_id) ON DELETE SET NULL (exercise_id)
);
CREATE INDEX exam_item_course_idx ON exam_item (course_id);
CREATE INDEX exam_item_question_idx ON exam_item (question_id);
CREATE INDEX exam_item_exercise_idx ON exam_item (exercise_id);
