package fr.studyhub.ai;

import java.util.EnumMap;
import java.util.Map;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Compte ce que deviennent les propositions d'un modèle, pour savoir quoi régler. Le journal ne montre que des nombres. */
public class Tally {

    public enum Outcome {
        KEPT("gardées"), MALFORMED("mal formées"), UNCITED("sans passage retrouvé"), KNOWN("déjà connues"),
        INCOMPLETE("à l'énoncé incomplet"), REFUSED("refusées à la vérification");

        private final String label;

        Outcome(String label) {
            this.label = label;
        }
    }

    private static final Logger log = LoggerFactory.getLogger(Tally.class);

    private final Map<Outcome, Integer> counts = new EnumMap<>(Outcome.class);

    public void add(Outcome outcome, int count) {
        counts.merge(outcome, count, Integer::sum);
    }

    public void add(Outcome outcome) {
        add(outcome, 1);
    }

    public void log(AiTask task) {
        log.info("Propositions {} : {}", task, this);
    }

    @Override
    public String toString() {
        return counts.entrySet().stream().filter(entry -> entry.getValue() > 0)
                .map(entry -> entry.getKey().label + " " + entry.getValue()).collect(Collectors.joining(", "));
    }
}
