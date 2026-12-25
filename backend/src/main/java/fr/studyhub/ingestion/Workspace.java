package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.springframework.util.FileSystemUtils;

/** Dossier provisoire, effacé à la fermeture. */
record Workspace(Path path) implements AutoCloseable {

    static Workspace open() throws IOException {
        return new Workspace(Files.createTempDirectory("analyse-"));
    }

    @Override
    public void close() throws IOException {
        FileSystemUtils.deleteRecursively(path);
    }
}
