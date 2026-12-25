package fr.studyhub.document;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** Efface du disque les fichiers des documents supprimés, notés en base par un déclencheur. */
@Component
public class DeletedFileCleaner {

    private static final Logger log = LoggerFactory.getLogger(DeletedFileCleaner.class);

    private final JdbcClient jdbc;
    private final FileStorage storage;
    private final TransactionTemplate transaction;

    DeletedFileCleaner(JdbcClient jdbc, FileStorage storage, TransactionTemplate transaction) {
        this.jdbc = jdbc;
        this.storage = storage;
        this.transaction = transaction;
    }

    @Scheduled(fixedDelayString = "PT1M")
    public void clean() {
        for (UUID versionId : jdbc.sql("select version_id from file_to_delete").query(UUID.class).list()) {
            try {
                transaction.executeWithoutResult(status -> deleteFile(versionId));
            } catch (UncheckedIOException e) {
                log.warn("Fichier {} pas encore effacé, nouvel essai dans une minute : {}", versionId, e.toString());
            }
        }
    }

    /** La ligne reste verrouillée jusqu'à l'effacement : une restauration ne peut pas replacer le fichier entre-temps. */
    private void deleteFile(UUID versionId) {
        if (jdbc.sql("delete from file_to_delete where version_id = ?").param(versionId).update() == 0) {
            return;
        }
        try {
            storage.delete(versionId);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
