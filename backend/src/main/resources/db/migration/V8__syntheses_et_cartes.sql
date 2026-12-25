-- Socle commun des contenus pour réviser : à quel cours ils appartiennent et d'où ils viennent.
CREATE TABLE learning_resource (
    id         uuid PRIMARY KEY,
    owner_id   uuid        NOT NULL,
    course_id  uuid        NOT NULL,
    -- DOCUMENT : recopié d'un document. AI : rédigé par un modèle d'après un document. USER : écrit à la main.
    origin     varchar(10) NOT NULL CHECK (origin IN ('DOCUMENT', 'AI', 'USER')),
    -- Modifié à la main depuis.
    edited     boolean     NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, owner_id),
    CONSTRAINT resource_course_fk FOREIGN KEY (course_id, owner_id)
        REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX learning_resource_course_idx ON learning_resource (course_id);

-- Passage dont vient un contenu. Copié : il reste vérifiable si le document change ou disparaît.
CREATE TABLE resource_source (
    resource_id uuid PRIMARY KEY,
    owner_id    uuid         NOT NULL,
    document_id uuid,
    title       varchar(300) NOT NULL,
    section     text         NOT NULL,
    page_start  integer      NOT NULL,
    page_end    integer      NOT NULL,
    excerpt     text         NOT NULL,
    CONSTRAINT resource_source_resource_fk FOREIGN KEY (resource_id, owner_id)
        REFERENCES learning_resource (id, owner_id) ON DELETE CASCADE,
    CONSTRAINT resource_source_document_fk FOREIGN KEY (document_id, owner_id)
        REFERENCES document (id, owner_id) ON DELETE SET NULL (document_id)
);
CREATE INDEX resource_source_document_idx ON resource_source (document_id);

CREATE TABLE summary_point (
    id       uuid PRIMARY KEY,
    owner_id uuid        NOT NULL,
    section  varchar(20) NOT NULL
             CHECK (section IN ('OBJECTIVE', 'NOTION', 'DEFINITION', 'PROPERTY', 'THEOREM', 'METHOD', 'EXAMPLE',
                                'PITFALL', 'MEMORIZE')),
    position integer     NOT NULL,
    content  text        NOT NULL CHECK (btrim(content) <> ''),
    CONSTRAINT summary_point_resource_fk FOREIGN KEY (id, owner_id)
        REFERENCES learning_resource (id, owner_id) ON DELETE CASCADE
);

CREATE TABLE flashcard (
    id          uuid PRIMARY KEY,
    owner_id    uuid        NOT NULL,
    question    text        NOT NULL CHECK (btrim(question) <> ''),
    answer      text        NOT NULL CHECK (btrim(answer) <> ''),
    explanation text        NOT NULL DEFAULT '',
    -- Une carte proposée par un modèle n'est révisée qu'une fois gardée. Écartée, elle n'est plus proposée.
    status      varchar(10) NOT NULL CHECK (status IN ('PROPOSED', 'KEPT', 'REJECTED')),
    -- Calculés à partir de flashcard_review. Nuls tant que la carte n'a pas été révisée.
    due_on      date,
    stability   double precision,
    difficulty  double precision,
    UNIQUE (id, owner_id),
    CONSTRAINT flashcard_resource_fk FOREIGN KEY (id, owner_id)
        REFERENCES learning_resource (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX flashcard_due_idx ON flashcard (owner_id, due_on) WHERE status = 'KEPT';

-- Chaque révision, jamais modifiée.
CREATE TABLE flashcard_review (
    flashcard_id uuid        NOT NULL,
    owner_id     uuid        NOT NULL,
    number       integer     NOT NULL CHECK (number > 0),
    -- 1 à revoir, 2 difficile, 3 bien, 4 facile.
    rating       integer     NOT NULL CHECK (rating BETWEEN 1 AND 4),
    -- Jour vu par la personne, dont le fuseau peut différer de celui du serveur.
    day          date        NOT NULL,
    reviewed_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (flashcard_id, number),
    CONSTRAINT review_flashcard_fk FOREIGN KEY (flashcard_id, owner_id)
        REFERENCES flashcard (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX flashcard_review_day_idx ON flashcard_review (owner_id, day);
