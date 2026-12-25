-- Dernière ouverture d'un document et page où la lecture s'est arrêtée.
CREATE TABLE document_reading (
    document_id uuid PRIMARY KEY,
    owner_id    uuid        NOT NULL,
    last_page   integer     NOT NULL CHECK (last_page > 0),
    opened_at   timestamptz NOT NULL,
    CONSTRAINT reading_document_fk FOREIGN KEY (document_id, owner_id) REFERENCES document (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX document_reading_recent_idx ON document_reading (owner_id, opened_at DESC);

-- Temps passé sur un cours, par jour du calendrier de l'utilisateur.
CREATE TABLE study_time (
    owner_id  uuid    NOT NULL,
    course_id uuid    NOT NULL,
    day       date    NOT NULL,
    seconds   integer NOT NULL CHECK (seconds BETWEEN 0 AND 86400),
    PRIMARY KEY (course_id, day),
    CONSTRAINT study_time_course_fk FOREIGN KEY (course_id, owner_id) REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX study_time_owner_day_idx ON study_time (owner_id, day);

-- Date de la dernière sauvegarde téléchargée. Ne fait pas partie des sauvegardes.
CREATE TABLE backup_record (
    owner_id       uuid PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    last_backup_at timestamptz NOT NULL
);
