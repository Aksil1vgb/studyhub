-- Ce que ce StudyHub a déjà reçu de chaque téléphone. Fait partie des sauvegardes : le téléphone y voit ce qui est arrivé.
CREATE TABLE phone_import (
    owner_id    uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    -- Tiré au sort par l'application à son installation.
    device_id   uuid        NOT NULL,
    -- Numéro du dernier changement reçu. Les précédents ne sont plus lus.
    last_change bigint      NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, device_id)
);

-- Le téléphone donne un total par jour : seul ce qui dépasse le total déjà reçu s'ajoute à study_time.
CREATE TABLE phone_study_time (
    owner_id  uuid    NOT NULL,
    device_id uuid    NOT NULL,
    course_id uuid    NOT NULL,
    day       date    NOT NULL,
    seconds   integer NOT NULL CHECK (seconds BETWEEN 0 AND 86400),
    PRIMARY KEY (owner_id, device_id, course_id, day),
    CONSTRAINT phone_study_time_course_fk FOREIGN KEY (course_id, owner_id)
        REFERENCES course (id, owner_id) ON DELETE CASCADE
);

-- Où se trouve ici une note du téléphone, et sa version à l'arrivée. Une autre version : elle a aussi changé ici.
CREATE TABLE phone_note (
    owner_id  uuid    NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    device_id uuid    NOT NULL,
    note_id   uuid    NOT NULL,
    target_id uuid    NOT NULL REFERENCES course_note (id) ON DELETE CASCADE,
    version   integer NOT NULL,
    PRIMARY KEY (owner_id, device_id, note_id)
);

-- Même chose pour la réponse à un exercice, qui n'a pas de version : son texte à l'arrivée.
CREATE TABLE phone_answer (
    owner_id   uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    device_id  uuid NOT NULL,
    attempt_id uuid NOT NULL,
    target_id  uuid NOT NULL REFERENCES exercise_attempt (id) ON DELETE CASCADE,
    answer     text NOT NULL,
    -- Texte d'ici placé avant celui du téléphone, quand les deux ont répondu.
    before     text NOT NULL,
    PRIMARY KEY (owner_id, device_id, attempt_id)
);
