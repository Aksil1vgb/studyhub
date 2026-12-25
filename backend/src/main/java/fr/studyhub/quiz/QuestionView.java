package fr.studyhub.quiz;

import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

/**
 * Question posée. {@code correct}, les explications et la source, qui contient la réponse, sont nuls tant que la question
 * n'est pas corrigée.
 *
 * @param questionId nul si la question a été supprimée depuis
 */
public record QuestionView(int number, UUID questionId, Level level, String statement, boolean multiple, List<ChoiceView> choices,
        List<Integer> chosen, Boolean correct, Origin origin, boolean edited, Source source) {

    public record ChoiceView(String text, Boolean correct, String explanation) {
    }

    /** {@code correct} : nul tant que la réponse n'est pas corrigée. */
    public static QuestionView of(int number, UUID questionId, AskedQuestion question, List<Integer> chosen, Boolean correct) {
        boolean shown = correct != null;
        return new QuestionView(number, questionId, question.level(), question.statement(), question.right().size() > 1,
                question.choices().stream().map(choice -> new ChoiceView(choice.text(), shown ? choice.correct() : null,
                        shown ? choice.explanation() : null)).toList(),
                chosen, correct, question.origin(), question.edited(), shown ? question.source() : null);
    }
}
