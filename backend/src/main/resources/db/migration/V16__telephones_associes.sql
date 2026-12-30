-- Téléphones avec lesquels cet ordinateur se synchronise, par leur partage de connexion.
CREATE TABLE phone_pairing (
    owner_id     uuid         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    -- Même identifiant que dans phone_import.
    device_id    uuid         NOT NULL,
    name         varchar(60)  NOT NULL,
    -- Nom que Windows donne au partage de connexion. L'ordinateur n'appelle rien sur les autres réseaux.
    network      varchar(200) NOT NULL,
    -- Empreinte SHA-256 du jeton que garde le téléphone.
    token_hash   char(64)     NOT NULL,
    paired_at    timestamptz  NOT NULL DEFAULT now(),
    last_sync_at timestamptz,
    PRIMARY KEY (owner_id, device_id)
);
