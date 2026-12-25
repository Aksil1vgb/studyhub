-- Fournisseurs ajoutés par la personne. La clé est chiffrée, et ces trois tables ne sont jamais sauvegardées.
CREATE TABLE cloud_provider (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    name       varchar(100) NOT NULL CHECK (btrim(name) <> ''),
    -- Ne change jamais : une autorisation vaut pour cette adresse.
    base_url   varchar(500) NOT NULL,
    api_key    bytea        NOT NULL,
    created_at timestamptz  NOT NULL DEFAULT now(),
    UNIQUE (id, owner_id),
    UNIQUE (owner_id, name)
);

CREATE TABLE cloud_model (
    id           uuid PRIMARY KEY,
    owner_id     uuid           NOT NULL,
    provider_id  uuid           NOT NULL,
    name         varchar(200)   NOT NULL CHECK (btrim(name) <> ''),
    -- En dollars par million de jetons.
    input_price  numeric(12, 4) NOT NULL CHECK (input_price >= 0),
    output_price numeric(12, 4) NOT NULL CHECK (output_price >= 0),
    created_at   timestamptz    NOT NULL DEFAULT now(),
    UNIQUE (provider_id, name),
    CONSTRAINT cloud_model_provider_fk FOREIGN KEY (provider_id, owner_id)
        REFERENCES cloud_provider (id, owner_id) ON DELETE CASCADE
);

-- Une ligne : ce cours peut être envoyé à ce fournisseur. Sans ligne, il ne part pas.
CREATE TABLE cloud_consent (
    provider_id uuid        NOT NULL,
    course_id   uuid        NOT NULL,
    owner_id    uuid        NOT NULL,
    granted_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider_id, course_id),
    CONSTRAINT consent_provider_fk FOREIGN KEY (provider_id, owner_id)
        REFERENCES cloud_provider (id, owner_id) ON DELETE CASCADE,
    CONSTRAINT consent_course_fk FOREIGN KEY (course_id, owner_id)
        REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX cloud_consent_course_idx ON cloud_consent (course_id);

ALTER TABLE ai_settings
    ALTER COLUMN default_model DROP NOT NULL,
    ADD COLUMN mode varchar(20) NOT NULL DEFAULT 'LOCAL' CHECK (mode IN ('LOCAL', 'AUTOMATIC', 'CLOUD')),
    -- Modèle en ligne proposé. Sans clé étrangère : une sauvegarde ne contient pas les fournisseurs.
    ADD COLUMN cloud_model_id uuid,
    ADD COLUMN monthly_limit numeric(8, 2) NOT NULL DEFAULT 5 CHECK (monthly_limit >= 0);

-- Un envoi en ligne est enregistré avant de partir, puis complété.
ALTER TABLE ai_call
    ADD COLUMN provider varchar(100),
    -- En dollars. Nul pour un modèle local.
    ADD COLUMN cost numeric(14, 6),
    -- Le fournisseur n'a pas donné le nombre de jetons, par exemple après un arrêt.
    ADD COLUMN cost_estimated boolean NOT NULL DEFAULT false;

ALTER TABLE conversation_message
    -- Fournisseur qui a déjà reçu cet échange. Sans clé étrangère, comme ci-dessus.
    ADD COLUMN provider_id uuid,
    ADD COLUMN provider varchar(100),
    -- Pourquoi ce modèle, en mode automatique.
    ADD COLUMN route_reason varchar(20);
