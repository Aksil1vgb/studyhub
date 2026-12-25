package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Lance un programme installé à côté du backend, sans interpréteur de commandes et avec une durée maximale. */
final class ExternalTool {

    private static final Logger log = LoggerFactory.getLogger(ExternalTool.class);

    private ExternalTool() {
    }

    /** {@code workspace} reçoit le journal du programme. Un nom de fichier ne peut pas devenir une commande. */
    static void run(Path workspace, Duration limit, List<String> command) throws IOException, InterruptedException {
        Path journal = workspace.resolve("journal.txt");
        ProcessBuilder builder = new ProcessBuilder(command).directory(workspace.toFile())
                .redirectErrorStream(true).redirectOutput(journal.toFile());
        // Laisse des cœurs au reste de l'ordinateur pendant la lecture d'un long document scanné.
        builder.environment().put("OMP_THREAD_LIMIT", "2");
        builder.environment().put("HOME", workspace.toString());
        Process process = builder.start();
        try {
            if (!process.waitFor(limit.toMillis(), TimeUnit.MILLISECONDS)) {
                throw new IOException(command.getFirst() + " a dépassé " + limit.toSeconds() + " s");
            }
        } finally {
            process.descendants().forEach(ProcessHandle::destroyForcibly);
            process.destroyForcibly();
        }
        if (process.exitValue() != 0) {
            String output = new String(Files.readAllBytes(journal), StandardCharsets.UTF_8);
            log.warn("{} a échoué : {}", command.getFirst(), output.substring(Math.max(0, output.length() - 2000)));
            throw new IOException(command.getFirst() + " a échoué, code " + process.exitValue());
        }
    }
}
