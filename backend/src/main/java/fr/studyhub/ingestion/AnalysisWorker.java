package fr.studyhub.ingestion;

import java.io.IOException;
import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/** Analyse les documents l'un après l'autre, en arrière-plan. La file d'attente est dans la base. */
@Component
class AnalysisWorker implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(AnalysisWorker.class);
    private static final long PAUSE_MS = 2000;
    private static final int MAX_ATTEMPTS = 3;

    private final AnalysisStore store;
    private final DocumentReader reader;
    private final AnalysisProperties properties;
    private volatile Thread thread;

    AnalysisWorker(AnalysisStore store, DocumentReader reader, AnalysisProperties properties) {
        this.store = store;
        this.reader = reader;
        this.properties = properties;
    }

    @Override
    public boolean isAutoStartup() {
        return properties.automatic();
    }

    @Override
    public void start() {
        // Démarré après l'affectation : la boucle s'arrête dès que ce champ ne désigne plus son fil.
        thread = Thread.ofPlatform().name("analyse").daemon().priority(Thread.MIN_PRIORITY).unstarted(this::loop);
        thread.start();
    }

    @Override
    public void stop() {
        Thread running = thread;
        thread = null;
        if (running != null) {
            running.interrupt();
            try {
                running.join(5000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    @Override
    public boolean isRunning() {
        return thread != null;
    }

    private void loop() {
        while (thread == Thread.currentThread()) {
            try {
                Optional<AnalysisStore.Job> job = store.claim();
                if (job.isPresent()) {
                    analyse(job.get());
                } else {
                    Thread.sleep(PAUSE_MS);
                }
            } catch (InterruptedException e) {
                return;
            } catch (RuntimeException e) {
                // Par exemple la base qui redémarre : l'analyse reprendra.
                log.warn("Analyse remise à plus tard", e);
                try {
                    Thread.sleep(PAUSE_MS);
                } catch (InterruptedException interrupted) {
                    return;
                }
            }
        }
    }

    private void analyse(AnalysisStore.Job job) throws InterruptedException {
        if (job.attempts() > MAX_ATTEMPTS) {
            store.fail(job, "L'analyse s'est arrêtée plusieurs fois avant la fin. Le document est peut-être trop lourd "
                    + "pour la mémoire disponible.");
            return;
        }
        try {
            store.complete(job, reader.read(job.versionId(), job.format(), store.ocrPages(job), progress(job)));
        } catch (IOException | StackOverflowError | OutOfMemoryError e) {
            log.warn("Document {} non analysé", job.versionId(), e);
            store.fail(job, "Ce document n'a pas pu être lu automatiquement. L'original reste disponible.");
        } catch (RuntimeException e) {
            if (Thread.currentThread().isInterrupted()) {
                throw new InterruptedException();
            }
            log.error("Document {} non analysé", job.versionId(), e);
            store.fail(job, "Une erreur interne a arrêté l'analyse. L'original reste disponible.");
        }
    }

    private DocumentReader.Progress progress(AnalysisStore.Job job) {
        return new DocumentReader.Progress() {

            private long last;

            @Override
            public void step(AnalysisStep step, int done, int total) {
                long now = System.nanoTime();
                // Un document de 300 pages se lit en quelques secondes : inutile d'écrire 300 fois.
                if (done == 0 || now - last > 500_000_000L) {
                    last = now;
                    store.progress(job, step, done, total);
                }
            }

            @Override
            public void ocrPage(PageLines page) {
                store.saveOcrPage(job, page);
            }
        };
    }
}
