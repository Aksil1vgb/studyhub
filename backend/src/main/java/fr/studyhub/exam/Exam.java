package fr.studyhub.exam;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import fr.studyhub.exercise.ExerciseBank;
import fr.studyhub.exercise.ExerciseResult;
import fr.studyhub.quiz.AskedQuestion;
import fr.studyhub.resource.Skill;

/** @param finishedAt nul pendant l'examen */
record Exam(UUID id, String title, int minutes, Instant startedAt, Instant finishedAt, List<Item> items) {

    static final int QUESTION_POINTS = 1;
    static final int EXERCISE_POINTS = 5;

    /**
     * Une question ou un exercice : l'un des deux est nul.
     *
     * @param courseId nul si le cours a été supprimé depuis
     * @param itemId   question ou exercice d'origine, nul s'il a été supprimé depuis
     * @param chosen   rangs cochés, nuls sans réponse
     * @param answer   réponse rédigée d'un exercice
     * @param score    1 juste, 0,5 en partie, 0 faux, nul tant que ce n'est pas évalué
     */
    record Item(int number, UUID courseId, String course, UUID itemId, AskedQuestion question, ExerciseBank.Given exercise,
            List<Integer> chosen, String answer, Double score) {

        int total() {
            return question == null ? EXERCISE_POINTS : QUESTION_POINTS;
        }

        double points() {
            return score == null ? 0 : score * total();
        }

        Skill skill() {
            return question == null ? Skill.EXERCISE : Skill.valueOf(question.level().name());
        }

        boolean answered() {
            return question == null ? !answer.isBlank() : chosen != null;
        }

        ExerciseResult result() {
            for (ExerciseResult result : ExerciseResult.values()) {
                if (score != null && result.score() == score) {
                    return result;
                }
            }
            return null;
        }
    }

    Instant deadline() {
        return startedAt.plus(Duration.ofMinutes(minutes));
    }

    /** Exercices que la personne n'a pas encore évalués. */
    int pending() {
        return finishedAt == null ? 0 : (int) items.stream().filter(item -> item.score() == null).count();
    }

    double points() {
        return items.stream().mapToDouble(Item::points).sum();
    }

    int total() {
        return items.stream().mapToInt(Item::total).sum();
    }

    /** Note sur 20, au dixième. Nulle tant que tout n'est pas évalué. */
    Double grade() {
        return finishedAt == null || pending() > 0 ? null : Math.round(points() * 200 / total()) / 10.0;
    }

    /** Au moins la moyenne. */
    boolean passed() {
        return grade() != null && points() * 2 >= total();
    }
}
