-- Modèle local choisi par défaut dans les paramètres.
CREATE TABLE ai_settings (
    owner_id      uuid PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    default_model varchar(200) NOT NULL
);

-- Une ligne par appel à un modèle, sans le texte envoyé ni la réponse.
CREATE TABLE ai_call (
    id            uuid PRIMARY KEY,
    owner_id      uuid         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    task          varchar(40)  NOT NULL,
    model         varchar(200) NOT NULL,
    cloud         boolean      NOT NULL,
    outcome       varchar(20)  NOT NULL CHECK (outcome IN ('COMPLETE', 'STOPPED', 'FAILED')),
    -- Cours dont une information figurait dans la demande. Gardés même si le cours est supprimé ensuite.
    course_ids    uuid[]       NOT NULL DEFAULT '{}',
    duration_ms   bigint       NOT NULL,
    prompt_tokens integer,
    output_tokens integer,
    created_at    timestamptz  NOT NULL
);
CREATE INDEX ai_call_owner_idx ON ai_call (owner_id, created_at);

-- Dernière mesure de chaque modèle sur cet ordinateur.
CREATE TABLE ai_model_measure (
    owner_id          uuid             NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    model             varchar(200)     NOT NULL,
    measured_at       timestamptz      NOT NULL,
    tokens_per_second double precision NOT NULL,
    load_ms           bigint           NOT NULL,
    memory_bytes      bigint,
    gpu_percent       integer,
    answers           jsonb            NOT NULL,
    PRIMARY KEY (owner_id, model)
);

CREATE TABLE conversation (
    id         uuid PRIMARY KEY,
    owner_id   uuid         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    title      varchar(200) NOT NULL CHECK (btrim(title) <> ''),
    course_id  uuid,
    subject_id uuid,
    -- Dernier modèle utilisé. Nul tant qu'aucune réponse n'a été demandée.
    model      varchar(200),
    created_at timestamptz  NOT NULL,
    updated_at timestamptz  NOT NULL,
    UNIQUE (id, owner_id),
    CHECK (course_id IS NULL OR subject_id IS NULL),
    -- Supprimer un cours ou une matière conserve la conversation.
    CONSTRAINT conversation_course_fk FOREIGN KEY (course_id, owner_id)
        REFERENCES course (id, owner_id) ON DELETE SET NULL (course_id),
    CONSTRAINT conversation_subject_fk FOREIGN KEY (subject_id, owner_id)
        REFERENCES subject (id, owner_id) ON DELETE SET NULL (subject_id)
);
CREATE INDEX conversation_recent_idx ON conversation (owner_id, updated_at DESC);
CREATE INDEX conversation_course_idx ON conversation (course_id);
CREATE INDEX conversation_subject_idx ON conversation (subject_id);

CREATE TABLE conversation_message (
    id              uuid PRIMARY KEY,
    owner_id        uuid        NOT NULL,
    conversation_id uuid        NOT NULL,
    position        integer     NOT NULL,
    role            varchar(10) NOT NULL CHECK (role IN ('USER', 'ASSISTANT')),
    content         text        NOT NULL,
    -- INTERRUPTED : arrêtée ou coupée par une panne. TRUNCATED : longueur maximale atteinte.
    status          varchar(20) NOT NULL DEFAULT 'COMPLETE'
                    CHECK (status IN ('COMPLETE', 'INTERRUPTED', 'TRUNCATED')),
    -- Nuls pour une question.
    model           varchar(200),
    cloud           boolean,
    duration_ms     bigint,
    course_ids      uuid[]      NOT NULL DEFAULT '{}',
    created_at      timestamptz NOT NULL,
    UNIQUE (conversation_id, position),
    CONSTRAINT message_conversation_fk FOREIGN KEY (conversation_id, owner_id)
        REFERENCES conversation (id, owner_id) ON DELETE CASCADE
);
