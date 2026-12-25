package fr.studyhub.quiz;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.stream.IntStream;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.InvalidRequestException;

/** Question copiée au moment où elle est posée : la modifier ensuite ne change pas un ancien résultat. */
public record AskedQuestion(Level level, String statement, List<Choice> choices, Origin origin, boolean edited, Source source) {

    /** Choix mélangés. */
    static AskedQuestion of(QuizQuestion question) {
        List<Choice> choices = new ArrayList<>(question.choices());
        Collections.shuffle(choices);
        return new AskedQuestion(question.level(), question.statement(), choices, question.origin(), question.edited(),
                question.source());
    }

    /** Rangs des choix justes. */
    List<Integer> right() {
        return IntStream.range(0, choices.size()).filter(i -> choices.get(i).correct()).boxed().toList();
    }

    /** {@code chosen} : rangs cochés, ou nul sans réponse, ce qui compte comme faux. */
    public boolean solvedBy(List<Integer> chosen) {
        return chosen != null && right().equals(chosen.stream().distinct().sorted().toList());
    }

    /** Rangs cochés sans doublon, dans l'ordre. Échoue si un choix n'existe pas. */
    public List<Integer> usable(List<Integer> chosen) {
        List<Integer> sorted = chosen.stream().distinct().sorted().toList();
        if (sorted.isEmpty() || sorted.getFirst() < 0 || sorted.getLast() >= choices.size()) {
            throw new InvalidRequestException("Ce choix n'existe pas.");
        }
        return sorted;
    }

    public AskedQuestion withSource(Source other) {
        return new AskedQuestion(level, statement, choices, origin, edited, other);
    }
}
