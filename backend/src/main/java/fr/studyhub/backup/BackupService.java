package fr.studyhub.backup;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.document.FileStorage;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;
import fr.studyhub.shared.UnusableFileException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.util.unit.DataSize;

@Service
class BackupService {

    record Copy(Instant createdAt, long sizeBytes) {
    }

    /** {@code lastBackupAt} est nul si aucune sauvegarde n'a été téléchargée. */
    record Status(Instant lastBackupAt, Copy safetyCopy) {
    }

    /** @param digest change dès qu'une donnée lue par le téléphone change */
    record PhoneCopy(String digest, Path file) {
    }

    private final BackupWriter writer;
    private final BackupRestorer restorer;
    private final FileStorage storage;
    private final JdbcClient jdbc;
    private final CurrentUser currentUser;
    private final long maxBytes;
    private final Path folder;
    /** Une seule sauvegarde ou restauration à la fois. */
    private final ReentrantLock busy = new ReentrantLock();

    BackupService(BackupWriter writer, BackupRestorer restorer, FileStorage storage, JdbcClient jdbc,
            CurrentUser currentUser, @Value("${studyhub.backup.max-size}") DataSize maxSize) throws IOException {
        this.writer = writer;
        this.restorer = restorer;
        this.storage = storage;
        this.jdbc = jdbc;
        this.currentUser = currentUser;
        this.maxBytes = maxSize.toBytes();
        this.folder = storage.folder("sauvegardes");
    }

    Status status() throws IOException {
        Instant last = jdbc.sql("select last_backup_at from backup_record where owner_id = ?").param(currentUser.id())
                .query((rs, row) -> rs.getTimestamp(1).toInstant()).optional().orElse(null);
        Path copy = safetyCopyPath();
        return new Status(last, Files.exists(copy)
                ? new Copy(Files.getLastModifiedTime(copy).toInstant(), Files.size(copy)) : null);
    }

    /** Prépare l'archive à télécharger. Elle remplace la précédente. */
    long prepare() throws IOException {
        return exclusively(() -> {
            write(preparedPath());
            return Files.size(preparedPath());
        });
    }

    /**
     * Copie destinée à un téléphone, sans les documents qu'il a déjà. Vide si rien n'a changé depuis {@code known}.
     * L'appelant supprime le fichier après l'envoi.
     */
    Optional<PhoneCopy> forPhone(UUID owner, Set<UUID> have, String known) throws IOException {
        return exclusively(() -> {
            Path target = folder.resolve(owner + "-telephone.zip");
            String digest = writer.writeForPhone(owner, target, have, known);
            return digest.equals(known) ? Optional.empty() : Optional.of(new PhoneCopy(digest, target));
        });
    }

    Path prepared() {
        return existing(preparedPath());
    }

    Path safetyCopy() {
        return existing(safetyCopyPath());
    }

    void recordDownload() {
        jdbc.sql("""
                insert into backup_record (owner_id, last_backup_at) values (?, ?)
                on conflict (owner_id) do update set last_backup_at = excluded.last_backup_at
                """).params(currentUser.id(), Timestamp.from(Instant.now())).update();
    }

    void deleteSafetyCopy() throws IOException {
        Files.deleteIfExists(safetyCopyPath());
    }

    void restore(InputStream content) throws IOException {
        exclusively(() -> {
            FileStorage.Received archive = storage.receive(content, maxBytes);
            try {
                if (Files.getFileStore(folder).getUsableSpace() < 2 * archive.size()) {
                    throw new UnusableFileException("Il n'y a pas assez d'espace disque pour restaurer cette sauvegarde.");
                }
                restorer.restore(currentUser.id(), archive.path(), this::keepSafetyCopy);
            } finally {
                storage.discard(archive);
            }
            return null;
        });
    }

    /** Copie des données actuelles, pour pouvoir revenir en arrière. Inutile si le compte est vide. */
    private void keepSafetyCopy() {
        boolean empty = jdbc.sql("select not exists (select 1 from subject where owner_id = ?)")
                .param(currentUser.id()).query(Boolean.class).single();
        if (empty) {
            return;
        }
        try {
            write(safetyCopyPath());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private void write(Path target) throws IOException {
        Path partial = target.resolveSibling(target.getFileName() + ".tmp");
        try {
            writer.write(currentUser.id(), partial);
            Files.move(partial, target, StandardCopyOption.ATOMIC_MOVE);
        } finally {
            Files.deleteIfExists(partial);
        }
    }

    private Path preparedPath() {
        return folder.resolve(currentUser.id() + "-a-telecharger.zip");
    }

    private Path safetyCopyPath() {
        return folder.resolve(currentUser.id() + "-avant-restauration.zip");
    }

    private static Path existing(Path path) {
        if (!Files.exists(path)) {
            throw new NotFoundException("Cette sauvegarde n'est plus disponible. Prépares-en une nouvelle.");
        }
        return path;
    }

    private interface Task<T> {
        T run() throws IOException;
    }

    private <T> T exclusively(Task<T> task) throws IOException {
        if (!busy.tryLock()) {
            throw new InvalidRequestException("Une sauvegarde ou une restauration est déjà en cours.");
        }
        try {
            return task.run();
        } finally {
            busy.unlock();
        }
    }

    /** Efface les archives laissées par un téléchargement passé : elles doublent la place occupée. */
    void deletePreparedOlderThan(Instant limit) throws IOException {
        try (var files = Files.list(folder)) {
            for (Path file : files.filter(f -> f.toString().endsWith("-a-telecharger.zip")).toList()) {
                if (Files.getLastModifiedTime(file).toInstant().isBefore(limit)) {
                    Files.deleteIfExists(file);
                }
            }
        }
    }
}
