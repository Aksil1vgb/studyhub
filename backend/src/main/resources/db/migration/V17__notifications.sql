-- Ce qui s'est fini en arrière-plan : lectures, rédactions par le modèle, réponses de l'assistant, synchronisations.
CREATE TABLE notification (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    -- Ce dont elle parle, par exemple les QCM d'un cours. Une nouvelle remplace la précédente sur le même sujet.
    topic      varchar(100) NOT NULL,
    kind       varchar(20)  NOT NULL,
    failed     boolean      NOT NULL,
    title      varchar(200) NOT NULL,
    detail     text         NOT NULL DEFAULT '',
    -- Page de l'interface à ouvrir.
    link       varchar(200) NOT NULL,
    -- Nul si elle ne parle pas d'un cours. Supprimée avec lui : son lien n'ouvrirait plus rien.
    course_id  uuid,
    created_at timestamptz  NOT NULL DEFAULT now(),
    read_at    timestamptz,
    UNIQUE (owner_id, topic),
    CONSTRAINT notification_course_fk FOREIGN KEY (course_id, owner_id) REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX notification_date_idx ON notification (owner_id, created_at DESC);
