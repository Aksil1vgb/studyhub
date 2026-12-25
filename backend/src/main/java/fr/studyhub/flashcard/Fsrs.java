package fr.studyhub.flashcard;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;

/**
 * Répétition espacée FSRS-6, avec ses réglages par défaut (https://github.com/open-spaced-repetition/fsrs4anki/wiki).
 * Fonctions pures : l'état d'une carte se recalcule toujours à partir de ses révisions.
 *
 * <p>StudyHub compte en jours entiers. Une carte oubliée revient le jour même, les autres au plus tôt le lendemain.
 */
final class Fsrs {

    record Review(LocalDate day, Rating rating) {
    }

    /**
     * @param stability  nombre de jours après lequel la probabilité de se souvenir est de 90 %
     * @param difficulty de 1, facile, à 10, difficile
     */
    record Memory(double stability, double difficulty) {
    }

    record Schedule(Memory memory, LocalDate dueOn) {
    }

    /** Au-delà d'un an, une carte ne serait plus revue pendant les études. */
    static final int MAX_DAYS = 365;

    private static final double[] W = {0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
            1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542};
    private static final double DECAY = -W[20];
    private static final double FACTOR = Math.pow(0.9, 1 / DECAY) - 1;
    private static final double MIN_STABILITY = 0.001;

    private Fsrs() {
    }

    /** Révisions dans l'ordre, au moins une. */
    static Schedule replay(List<Review> reviews) {
        Memory memory = null;
        LocalDate last = null;
        for (Review review : reviews) {
            // Une horloge reculée ne doit pas compter comme du temps passé.
            long days = last == null ? 0 : Math.max(0, ChronoUnit.DAYS.between(last, review.day()));
            memory = next(memory, days, review.rating());
            last = last == null || review.day().isAfter(last) ? review.day() : last;
        }
        return new Schedule(memory, last.plusDays(interval(memory, reviews.getLast().rating())));
    }

    /** Jours avant la prochaine révision. La cible de 90 % rend cet intervalle égal à la stabilité. */
    static int interval(Memory memory, Rating rating) {
        return rating == Rating.AGAIN ? 0 : (int) Math.clamp(Math.round(memory.stability()), 1, MAX_DAYS);
    }

    /** {@code memory} est nulle à la première révision. */
    static Memory next(Memory memory, long days, Rating rating) {
        int grade = rating.number();
        if (memory == null) {
            return new Memory(W[grade - 1], clampDifficulty(initialDifficulty(grade)));
        }
        double s = memory.stability();
        double d = memory.difficulty();
        double stability;
        if (days == 0) {
            double increase = Math.exp(W[17] * (grade - 3 + W[18])) * Math.pow(s, -W[19]);
            stability = s * (rating == Rating.AGAIN ? increase : Math.max(increase, 1));
        } else {
            double recall = Math.pow(1 + FACTOR * days / s, DECAY);
            if (rating == Rating.AGAIN) {
                stability = Math.min(W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - recall) * W[14]),
                        s / Math.exp(W[17] * W[18]));
            } else {
                double modifier = rating == Rating.HARD ? W[15] : rating == Rating.EASY ? W[16] : 1;
                stability = s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9])
                        * (Math.exp((1 - recall) * W[10]) - 1) * modifier);
            }
        }
        double change = -W[6] * (grade - 3) * (10 - d) / 9;
        double difficulty = W[7] * initialDifficulty(Rating.EASY.number()) + (1 - W[7]) * (d + change);
        return new Memory(Math.max(stability, MIN_STABILITY), clampDifficulty(difficulty));
    }

    private static double initialDifficulty(int grade) {
        return W[4] - Math.exp(W[5] * (grade - 1)) + 1;
    }

    private static double clampDifficulty(double difficulty) {
        return Math.clamp(difficulty, 1, 10);
    }
}
