package fr.studyhub.search;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import fr.studyhub.ai.Embedder;
import fr.studyhub.ingestion.AnalysedText;
import fr.studyhub.shared.AiException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/** Prépare la recherche dans les documents validés, l'un après l'autre, en arrière-plan. */
@Component
class IndexWorker implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(IndexWorker.class);
    private static final long PAUSE_MS = 2000;
    /** Ollama met une à trois minutes à démarrer avec le PC. */
    private static final long PAUSE_WITHOUT_OLLAMA_MS = 15_000;
    private static final int BATCH = 16;
    private static final int MAX_ATTEMPTS = 3;

    private final IndexStore store;
    private final AnalysedText texts;
    private final Embedder embedder;
    private final SearchProperties properties;
    private volatile Thread thread;
    /** Ce qui empêche d'indexer, à afficher tel quel. */
    private volatile String problem;
    private IndexStore.Job failing;
    private int attempts;

    IndexWorker(IndexStore store, AnalysedText texts, Embedder embedder, SearchProperties properties) {
        this.store = store;
        this.texts = texts;
        this.embedder = embedder;
        this.properties = properties;
    }

    String problem() {
        return problem;
    }

    @Override
    public boolean isAutoStartup() {
        return properties.automatic();
    }

    @Override
    public void start() {
        // Démarré après l'affectation : la boucle s'arrête dès que ce champ ne désigne plus son fil.
        thread = Thread.ofPlatform().name("indexation").daemon().priority(Thread.MIN_PRIORITY).unstarted(this::loop);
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
        boolean first = true;
        while (thread == Thread.currentThread()) {
            long pause = 0;
            try {
                if (first) {
                    store.forgetFailures();
                    first = false;
                }
                Optional<IndexStore.Job> job = store.next(embedder.model());
                if (job.isEmpty()) {
                    pause = PAUSE_MS;
                    problem = null;
                } else if (!index(job.get())) {
                    pause = PAUSE_WITHOUT_OLLAMA_MS;
                }
            } catch (RuntimeException e) {
                // Par exemple la base qui redémarre, ou le document supprimé pendant le calcul.
                log.warn("Indexation remise à plus tard", e);
                pause = PAUSE_MS;
            }
            try {
                Thread.sleep(pause);
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    /** Faux s'il vaut mieux attendre avant de recommencer. */
    private boolean index(IndexStore.Job job) {
        String model = embedder.model();
        try {
            List<Chunker.Chunk> chunks = Chunker.split(texts.pages(job.versionId()), texts.sections(job.versionId()));
            List<float[]> vectors = new ArrayList<>();
            for (int i = 0; i < chunks.size() && thread != null; i += BATCH) {
                vectors.addAll(embedder.embedPassages(chunks.subList(i, Math.min(i + BATCH, chunks.size())).stream()
                        .map(chunk -> job.title() + "\n" + chunk.section() + "\n\n" + chunk.content()).toList()));
            }
            if (vectors.size() == chunks.size()) {
                store.replace(job, model, chunks, vectors);
            }
            problem = null;
            return true;
        } catch (AiException e) {
            if (e.code() != AiException.Code.AI_FAILED) {
                log.info("Indexation en attente : {}", e.getMessage());
                problem = e.getMessage();
                return false;
            }
            attempts = job.equals(failing) ? attempts + 1 : 1;
            failing = job;
            log.warn("Document {} non indexé, essai {}", job.versionId(), attempts, e);
            if (attempts >= MAX_ATTEMPTS) {
                // Un document impossible ne doit pas bloquer les suivants.
                store.fail(job, model, "Ce document n'a pas pu être préparé pour la recherche.");
                return true;
            }
            return false;
        }
    }
}
