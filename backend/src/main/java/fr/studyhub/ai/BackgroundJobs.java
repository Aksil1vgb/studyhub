package fr.studyhub.ai;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

import fr.studyhub.shared.AiException;
import fr.studyhub.shared.InvalidRequestException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Lectures longues par un modèle, hors de la requête qui les demande. Leur avancement reste en mémoire : un redémarrage
 * les arrête, et ce qui était déjà enregistré est gardé.
 */
@Component
public class BackgroundJobs {

    /**
     * @param done    pages lues, sur {@code total}
     * @param found   éléments trouvés
     * @param skipped pages dont la réponse du modèle était inutilisable
     * @param error   raison de l'arrêt, à afficher telle quelle, ou nulle
     */
    public record State(boolean running, int done, int total, int found, int skipped, String error) {
    }

    /** Travail en cours, vu par celui qui l'exécute. */
    public final class Run {

        private final Object key;
        private final StopSignal stop = new StopSignal();

        private Run(Object key) {
            this.key = key;
        }

        public StopSignal stop() {
            return stop;
        }

        public void advance(int pages, int found, int skipped) {
            states.computeIfPresent(key, (k, s) -> new State(true, s.done() + pages, s.total(), s.found() + found,
                    s.skipped() + skipped, null));
        }
    }

    private static final Logger log = LoggerFactory.getLogger(BackgroundJobs.class);

    private final Map<Object, State> states = new ConcurrentHashMap<>();
    private final Map<Object, Run> running = new ConcurrentHashMap<>();

    /** Dernier travail depuis le démarrage de l'application, ou nul. */
    public State state(Object key) {
        return states.get(key);
    }

    public void stop(Object key) {
        Run run = running.get(key);
        if (run != null) {
            run.stop.request();
        }
    }

    /** {@code key} désigne le travail et ce qu'il lit : un seul à la fois par clé. */
    public void start(Object key, int total, Consumer<Run> work) {
        Run run = begin(key, total);
        Thread.ofVirtual().name("lecture-" + key).start(() -> {
            try {
                execute(run, work);
            } catch (AiException e) {
                log.warn("Lecture par le modèle arrêtée", e);
            } catch (RuntimeException e) {
                log.error("Lecture par le modèle arrêtée", e);
            }
        });
    }

    /** Même travail dans le fil qui appelle, jusqu'à la fin. Une erreur est affichée comme d'habitude, puis transmise. */
    public State runNow(Object key, int total, Consumer<Run> work) {
        execute(begin(key, total), work);
        return state(key);
    }

    private Run begin(Object key, int total) {
        Run run = new Run(key);
        if (running.putIfAbsent(key, run) != null) {
            throw new InvalidRequestException("Ce travail est déjà en cours.");
        }
        states.put(key, new State(true, 0, total, 0, 0, null));
        return run;
    }

    private void execute(Run run, Consumer<Run> work) {
        String error = null;
        try {
            work.accept(run);
        } catch (AiException e) {
            error = e.getMessage();
            throw e;
        } catch (RuntimeException e) {
            error = "Une erreur interne a arrêté le travail.";
            throw e;
        } finally {
            String message = error;
            states.computeIfPresent(run.key, (k, s) ->
                    new State(false, s.done(), s.total(), s.found(), s.skipped(), message));
            running.remove(run.key);
        }
    }
}
