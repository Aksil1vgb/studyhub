package fr.studyhub.quiz;

import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import fr.studyhub.ai.Benchmark;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.ModelCatalog;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.notification.Notice;
import fr.studyhub.notification.Notifications;
import fr.studyhub.quiz.PreparationStore.Entry;
import fr.studyhub.quiz.PreparationStore.Job;
import fr.studyhub.quiz.PreparationStore.State;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.shared.AiException;
import fr.studyhub.shared.InvalidRequestException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * Prépare les questions des cours de la file, l'un après l'autre. Personne ne regarde : un cours en échec n'arrête pas
 * les suivants, et la file attend si Ollama est arrêté.
 */
@Component
class PreparationWorker implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(PreparationWorker.class);
    private static final long PAUSE_MS = 2000;
    private static final int MAX_ATTEMPTS = 3;

    private final PreparationStore store;
    private final QuizWriter writer;
    private final ValidatedText texts;
    private final ModelCatalog models;
    private final Benchmark benchmark;
    private final Notifications notifications;
    private final Duration retryDelay;
    private volatile Thread thread;

    PreparationWorker(PreparationStore store, QuizWriter writer, ValidatedText texts, ModelCatalog models,
            Benchmark benchmark, Notifications notifications, @Value("${studyhub.quiz.retry-delay}") Duration retryDelay) {
        this.store = store;
        this.writer = writer;
        this.texts = texts;
        this.models = models;
        this.benchmark = benchmark;
        this.notifications = notifications;
        this.retryDelay = retryDelay;
    }

    @Override
    public void start() {
        store.recover();
        thread = Thread.ofPlatform().name("preparation").daemon().unstarted(this::loop);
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
                Optional<Job> job = store.claim();
                if (job.isEmpty()) {
                    Thread.sleep(PAUSE_MS);
                } else if (!prepare(job.get())) {
                    Thread.sleep(retryDelay);
                }
            } catch (InterruptedException e) {
                return;
            } catch (RuntimeException e) {
                if (thread != Thread.currentThread()) {
                    return;
                }
                // Par exemple la base qui redémarre.
                log.warn("Préparation des QCM remise à plus tard", e);
                try {
                    Thread.sleep(retryDelay);
                    store.recover();
                } catch (InterruptedException interrupted) {
                    return;
                } catch (RuntimeException again) {
                    log.warn("La file des QCM reste illisible", again);
                }
            }
        }
    }

    /** Faux s'il faut attendre avant de continuer. */
    private boolean prepare(Job job) throws InterruptedException {
        LocalModel model;
        CourseMaterial material;
        try {
            benchmark.requireIdle();
            model = models.requireDefault(job.ownerId());
        } catch (AiException | InvalidRequestException e) {
            store.postpone(job, e.getMessage(), false);
            return false;
        }
        try {
            List<UUID> documents = texts.toRead(job.ownerId()).getOrDefault(job.courseId(), ValidatedText.NOTHING).documentIds();
            material = CourseMaterial.of(job.ownerId(), job.courseId(), documents, texts);
        } catch (InvalidRequestException e) {
            finish(job, State.FAILED, 0, e.getMessage());
            return true;
        }
        store.started(job);
        try {
            var result = writer.write(job.ownerId(), job.courseId(), material, model, () -> store.isRunning(job));
            // Arrêté depuis la page du cours : seul ce cours s'arrête.
            finish(job, result.done() < result.total() ? State.STOPPED : State.DONE, result.skipped(), null);
            return true;
        } catch (InvalidRequestException e) {
            // Une rédaction demandée à la main est en cours pour ce cours.
            store.postpone(job, e.getMessage(), false);
            return false;
        } catch (RuntimeException e) {
            if (thread != Thread.currentThread()) {
                throw new InterruptedException();
            }
            return failed(job, e);
        }
    }

    private boolean failed(Job job, RuntimeException e) {
        boolean answered = e instanceof AiException ai && ai.code() == AiException.Code.AI_FAILED;
        String message = e instanceof AiException ? e.getMessage() : "Une erreur interne a arrêté la préparation.";
        if (e instanceof AiException && !answered) {
            store.postpone(job, message, false);
            return false;
        }
        log.warn("Questions du cours {} non préparées, essai {}", job.courseId(), job.attempts(), e);
        if (job.attempts() < MAX_ATTEMPTS) {
            store.postpone(job, message, true);
            return false;
        }
        finish(job, State.FAILED, 0, message);
        return true;
    }

    /** Le dernier cours de la file annonce le bilan de tous. */
    private void finish(Job job, State state, int skipped, String message) {
        if (!store.finish(job, state, skipped, message) || store.isPending(job.ownerId())) {
            return;
        }
        List<Entry> courses = store.list(job.ownerId());
        int found = courses.stream().mapToInt(Entry::found).sum();
        int ready = (int) courses.stream().filter(course -> course.found() > 0).count();
        int failed = (int) courses.stream().filter(course -> course.state() == State.FAILED).count();
        notifications.add(new Notice(job.ownerId(), "PREPARATION", Notice.Kind.QUIZ, ready == 0 && failed > 0,
                "Préparation des QCM finie : " + Notice.count(found, "question", "questions"),
                "Questions prêtes pour %d cours sur %d.".formatted(ready, courses.size())
                        + (failed == 0 ? "" : " " + Notice.count(failed, "cours en échec.", "cours en échec.")),
                "/matieres", null));
    }
}
