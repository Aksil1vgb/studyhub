package fr.studyhub.backup;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipFile;

import fr.studyhub.document.FileStorage;
import fr.studyhub.shared.UnusableFileException;

import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Remplace toutes les données d'un compte par celles d'une sauvegarde. Tout réussit, ou rien ne change. */
@Component
class BackupRestorer {

    private static final int MAX_MANIFEST_BYTES = 20 * 1024 * 1024;

    private final JdbcClient jdbc;
    private final BackupTables tables;
    private final FileStorage storage;
    private final JsonMapper json;
    private final TransactionTemplate transaction;

    BackupRestorer(JdbcClient jdbc, BackupTables tables, FileStorage storage, JsonMapper json,
            TransactionTemplate transaction) {
        this.jdbc = jdbc;
        this.tables = tables;
        this.storage = storage;
        this.json = json;
        this.transaction = transaction;
    }

    /** {@code beforeReplacing} s'exécute une fois l'archive contrôlée, avant le premier changement. */
    void restore(UUID ownerId, Path archive, Runnable beforeReplacing) throws IOException {
        Map<UUID, FileStorage.Received> files = new HashMap<>();
        try (ZipFile zip = open(archive)) {
            Manifest manifest = manifest(zip);
            extractFiles(zip, manifest, files);
            beforeReplacing.run();
            replace(ownerId, zip, files);
        } finally {
            for (FileStorage.Received file : files.values()) {
                storage.discard(file);
            }
        }
    }

    private static ZipFile open(Path archive) {
        try {
            return new ZipFile(archive.toFile());
        } catch (IOException e) {
            throw notABackup();
        }
    }

    private Manifest manifest(ZipFile zip) throws IOException {
        ZipEntry entry = zip.getEntry(Manifest.ENTRY);
        if (entry == null) {
            throw notABackup();
        }
        Manifest manifest;
        try (InputStream in = zip.getInputStream(entry)) {
            manifest = json.readValue(in.readNBytes(MAX_MANIFEST_BYTES), Manifest.class);
        } catch (JacksonException e) {
            throw damaged(e);
        }
        if (manifest.format() > Manifest.FORMAT || manifest.schema() > tables.schemaVersion()) {
            throw new UnusableFileException(
                    "Cette sauvegarde vient d'une version plus récente de StudyHub. Mets l'application à jour d'abord.");
        }
        if (manifest.files() == null) {
            throw damaged(null);
        }
        return manifest;
    }

    /** Extrait les documents dans des fichiers provisoires et vérifie leur empreinte. */
    private void extractFiles(ZipFile zip, Manifest manifest, Map<UUID, FileStorage.Received> files)
            throws IOException {
        try (BufferedReader rows = rows(zip, "document_version")) {
            for (String line; (line = rows.readLine()) != null;) {
                JsonNode row = json.readTree(line);
                UUID id = UUID.fromString(row.path("id").asString());
                String path = manifest.files().get(id);
                ZipEntry entry = path == null ? null : zip.getEntry(path);
                if (entry == null) {
                    throw damaged(null);
                }
                try (InputStream in = zip.getInputStream(entry)) {
                    files.put(id, storage.receive(in, row.path("size_bytes").asLong()));
                }
                if (!files.get(id).sha256().equals(row.path("sha256").asString())) {
                    throw damaged(null);
                }
            }
        } catch (JacksonException | IllegalArgumentException | ZipException e) {
            throw damaged(e);
        }
    }

    private void replace(UUID ownerId, ZipFile zip, Map<UUID, FileStorage.Received> files) throws IOException {
        List<UUID> added = new ArrayList<>();
        try {
            transaction.executeWithoutResult(status -> {
                try {
                    replaceRows(ownerId, zip, files);
                    for (var file : files.entrySet()) {
                        if (!Files.exists(storage.path(file.getKey()))) {
                            added.add(file.getKey());
                        }
                        storage.keep(file.getValue(), file.getKey());
                    }
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
            });
        } catch (RuntimeException e) {
            for (UUID id : added) {
                storage.delete(id);
            }
            throw e instanceof DataAccessException || e instanceof JacksonException ? damaged(e) : e;
        }
    }

    private void replaceRows(UUID ownerId, ZipFile zip, Map<UUID, FileStorage.Received> files) throws IOException {
        for (String table : BackupTables.IN_ORDER.reversed()) {
            jdbc.sql("delete from " + table + " where owner_id = ?").param(ownerId).update();
        }
        // Un document restauré peut avoir été supprimé juste avant : son fichier ne doit plus être effacé.
        for (UUID id : files.keySet()) {
            jdbc.sql("delete from file_to_delete where version_id = ?").param(id).update();
        }
        for (String table : BackupTables.IN_ORDER) {
            insertRows(ownerId, zip, table);
        }
    }

    private void insertRows(UUID ownerId, ZipFile zip, String table) throws IOException {
        // Une sauvegarde plus ancienne ne contient pas les tables ajoutées depuis.
        if (zip.getEntry(Manifest.rowsEntry(table)) == null) {
            return;
        }
        List<String> known = tables.columns(table);
        try (BufferedReader rows = rows(zip, table)) {
            for (String line; (line = rows.readLine()) != null;) {
                JsonNode row = json.readTree(line);
                // Noms pris dans la base, jamais dans l'archive. Une colonne absente prend sa valeur par défaut.
                String columns = known.stream().filter(c -> row.has(c) && !c.equals("owner_id"))
                        .collect(Collectors.joining(", "));
                jdbc.sql("insert into %1$s (owner_id, %2$s) select :owner, %2$s from jsonb_populate_record(null::%1$s, :row::jsonb)"
                        .formatted(table, columns)).param("owner", ownerId).param("row", line).update();
            }
        }
    }

    private static BufferedReader rows(ZipFile zip, String table) throws IOException {
        ZipEntry entry = zip.getEntry(Manifest.rowsEntry(table));
        InputStream in = entry == null ? InputStream.nullInputStream() : zip.getInputStream(entry);
        return new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
    }

    private static UnusableFileException notABackup() {
        return new UnusableFileException(
                "Ce fichier n'est pas une sauvegarde StudyHub. Choisis le ZIP téléchargé, sans le décompresser.");
    }

    private static UnusableFileException damaged(Exception cause) {
        UnusableFileException e = new UnusableFileException(
                "Cette sauvegarde est incomplète ou abîmée. Rien n'a été changé dans StudyHub.");
        if (cause != null) {
            e.initCause(cause);
        }
        return e;
    }
}
