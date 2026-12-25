package fr.studyhub.document;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.UUID;

import fr.studyhub.shared.UnusableFileException;

import org.springframework.stereotype.Component;

/** Fichiers originaux sur le disque, nommés par identifiant : le nom d'origine ne touche jamais au système de fichiers. */
@Component
public class FileStorage {

    /** Fichier reçu, pas encore rattaché à un document. */
    public record Received(Path path, long size, String sha256) {
    }

    private final Path directory;
    private final Path incoming;
    private final long maxBytes;

    FileStorage(FileStorageProperties properties) throws IOException {
        this.directory = properties.directory().toAbsolutePath();
        this.incoming = directory.resolve("reception");
        this.maxBytes = properties.maxSize().toBytes();
        Files.createDirectories(incoming);
        // Restes d'imports interrompus par un arrêt.
        try (var leftovers = Files.list(incoming)) {
            for (Path leftover : leftovers.toList()) {
                Files.deleteIfExists(leftover);
            }
        }
    }

    public Received receive(InputStream source) throws IOException {
        return receive(source, maxBytes);
    }

    /** Copie dans un fichier provisoire, à placer avec {@link #keep} ou à effacer avec {@link #discard}. */
    public Received receive(InputStream source, long maxBytes) throws IOException {
        Path target = Files.createTempFile(incoming, "", ".tmp");
        try {
            MessageDigest digest = sha256();
            long size;
            try (InputStream in = new DigestInputStream(source, digest); OutputStream out = Files.newOutputStream(target)) {
                size = copy(in, out, maxBytes);
            }
            if (size > maxBytes) {
                throw new UnusableFileException(
                        "Ce fichier dépasse la limite de %d Mo.".formatted(maxBytes / (1024 * 1024)));
            }
            return new Received(target, size, HexFormat.of().formatHex(digest.digest()));
        } catch (IOException | RuntimeException e) {
            Files.deleteIfExists(target);
            throw e;
        }
    }

    public void keep(Received received, UUID versionId) throws IOException {
        Files.move(received.path(), path(versionId), StandardCopyOption.ATOMIC_MOVE);
    }

    public void discard(Received received) throws IOException {
        Files.deleteIfExists(received.path());
    }

    public void delete(UUID versionId) throws IOException {
        Files.deleteIfExists(path(versionId));
        Files.deleteIfExists(convertedPath(versionId));
    }

    public Path path(UUID versionId) {
        return directory.resolve(versionId.toString());
    }

    /** Copie PDF d'un document DOCX ou PPTX. Peut manquer : elle se refabrique à partir de l'original. */
    public Path convertedPath(UUID versionId) {
        return directory.resolve(versionId + ".pdf");
    }

    /** Dossier d'un autre module, sur le même disque que les documents. */
    public Path folder(String name) throws IOException {
        return Files.createDirectories(directory.resolve(name));
    }

    /** S'arrête dès que la limite est dépassée, et renvoie alors une taille supérieure à celle-ci. */
    private static long copy(InputStream in, OutputStream out, long maxBytes) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long size = 0;
        for (int n; size <= maxBytes && (n = in.read(buffer)) != -1; size += n) {
            out.write(buffer, 0, n);
        }
        return size;
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
