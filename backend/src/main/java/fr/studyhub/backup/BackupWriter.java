package fr.studyhub.backup;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import fr.studyhub.document.FileStorage;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.json.JsonMapper;

/**
 * Écrit une archive ZIP qui sert à la fois de sauvegarde et d'export :
 * les données exactes pour StudyHub, et les fichiers et les notes rangés par matière pour une personne.
 */
@Component
class BackupWriter {

    private static final String README = """
            Sauvegarde StudyHub

            Le dossier « Mes cours » contient tes documents et tes notes. Tu peux les ouvrir sans StudyHub.
            Pour tout remettre dans StudyHub : Paramètres, Sauvegarde, « Restaurer une sauvegarde ».
            Choisis alors ce fichier ZIP tel quel, sans le décompresser ni le modifier.
            """;

    /** Où ranger un élément : « Mes cours/matière/chapitre/cours ». */
    private static final String LOCATION = """
            s.name as subject, h.title as chapter, c.title as course
            from course c join subject s on s.id = c.subject_id left join chapter h on h.id = c.chapter_id
            """;

    private record FileRow(UUID versionId, String title, String role, String originalName, String subject,
            String chapter, String course) {
    }

    private record NoteRow(String title, String content, String subject, String chapter, String course) {
    }

    private final JdbcClient jdbc;
    private final BackupTables tables;
    private final FileStorage storage;
    private final JsonMapper json;

    BackupWriter(JdbcClient jdbc, BackupTables tables, FileStorage storage, JsonMapper json) {
        this.jdbc = jdbc;
        this.tables = tables;
        this.storage = storage;
        this.json = json;
    }

    /** Toutes les lectures voient la base au même instant, même si l'application est utilisée pendant ce temps. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    void write(UUID ownerId, Path target) throws IOException {
        ArchivePaths paths = new ArchivePaths();
        Map<UUID, String> files = locateFiles(ownerId, paths);
        try (ZipOutputStream zip = new ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(target)))) {
            zip.setLevel(Deflater.BEST_SPEED);
            put(zip, Manifest.ENTRY, json.writeValueAsString(
                    new Manifest(Manifest.FORMAT, tables.schemaVersion(), Instant.now(), files)));
            put(zip, "LISEZ-MOI.txt", README);
            for (String table : BackupTables.IN_ORDER) {
                writeRows(zip, table, ownerId);
            }
            // Les PDF sont déjà compressés : recommencer coûterait beaucoup de temps sans rien gagner.
            zip.setLevel(Deflater.NO_COMPRESSION);
            for (var file : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getValue()));
                Files.copy(storage.path(file.getKey()), zip);
                zip.closeEntry();
            }
            writeNotes(zip, ownerId, paths);
        }
    }

    private void writeRows(ZipOutputStream zip, String table, UUID ownerId) throws IOException {
        zip.putNextEntry(new ZipEntry(Manifest.rowsEntry(table)));
        // to_jsonb échappe les retours à la ligne : une ligne de texte par ligne de la table.
        try (var rows = jdbc.sql("select to_jsonb(t)::text from " + table + " t where owner_id = ?").withFetchSize(100)
                .param(ownerId).query(String.class).stream()) {
            rows.forEach(row -> {
                try {
                    zip.write(row.getBytes(StandardCharsets.UTF_8));
                    zip.write('\n');
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
            });
        }
        zip.closeEntry();
    }

    private Map<UUID, String> locateFiles(UUID ownerId, ArchivePaths paths) {
        Map<UUID, String> files = new LinkedHashMap<>();
        for (FileRow row : jdbc.sql("""
                select v.id as version_id, d.title, d.role, v.original_name, l.subject, l.chapter, l.course
                from document_version v join document d on d.id = v.document_id
                join (select c.id, %s) l on l.id = d.course_id
                where v.owner_id = ? order by l.subject, l.course, d.created_at, v.number
                """.formatted(LOCATION)).param(ownerId).query(FileRow.class).list()) {
            if (!Files.isRegularFile(storage.path(row.versionId()))) {
                throw new InvalidRequestException("Le fichier du document « %s » (cours « %s ») est introuvable. "
                        .formatted(row.title(), row.course()) + "Supprime ce document, puis recommence.");
            }
            files.put(row.versionId(), paths.unique(
                    folder(row.subject(), row.chapter(), row.course()) + "/" + row.role(), row.originalName()));
        }
        return files;
    }

    private void writeNotes(ZipOutputStream zip, UUID ownerId, ArchivePaths paths) throws IOException {
        for (NoteRow note : jdbc.sql("""
                select n.title, n.content, l.subject, l.chapter, l.course
                from course_note n join (select c.id, %s) l on l.id = n.course_id
                where n.owner_id = ? order by n.created_at
                """.formatted(LOCATION)).param(ownerId).query(NoteRow.class).list()) {
            String title = note.title().isEmpty() ? "Note sans titre" : note.title();
            put(zip, paths.unique(folder(note.subject(), note.chapter(), note.course()) + "/NOTES", title + ".md"),
                    note.content());
        }
    }

    private static String folder(String subject, String chapter, String course) {
        return "Mes cours/" + ArchivePaths.folder(subject) + "/"
                + (chapter == null ? "" : ArchivePaths.folder(chapter) + "/") + ArchivePaths.folder(course);
    }

    private static void put(ZipOutputStream zip, String name, String content) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(content.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }
}
