-- Visuel à manipuler. La configuration est vérifiée par le serveur, puis calculée et dessinée par l'interface.
CREATE TABLE visual (
    id        uuid PRIMARY KEY,
    owner_id  uuid         NOT NULL,
    title     varchar(200) NOT NULL CHECK (btrim(title) <> ''),
    -- Ce qu'il faut observer.
    note      text         NOT NULL DEFAULT '',
    config    jsonb        NOT NULL CHECK (config ? 'kind'),
    -- Écarté : plus affiché, et pas proposé à nouveau.
    discarded boolean      NOT NULL DEFAULT false,
    CONSTRAINT visual_resource_fk FOREIGN KEY (id, owner_id)
        REFERENCES learning_resource (id, owner_id) ON DELETE CASCADE
);
