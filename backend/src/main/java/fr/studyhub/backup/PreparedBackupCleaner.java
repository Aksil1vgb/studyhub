package fr.studyhub.backup;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class PreparedBackupCleaner {

    private static final Duration KEPT = Duration.ofHours(1);

    private final BackupService backups;

    PreparedBackupCleaner(BackupService backups) {
        this.backups = backups;
    }

    @Scheduled(fixedDelayString = "PT10M")
    void clean() throws IOException {
        backups.deletePreparedOlderThan(Instant.now().minus(KEPT));
    }
}
