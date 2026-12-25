package fr.studyhub.progress;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.stream.Stream;

import fr.studyhub.resource.Evaluation;
import fr.studyhub.resource.Skill;

/**
 * Statut d'un cours et les faits qui l'expliquent. Lire le cours ne suffit jamais à dépasser « En cours ».
 *
 * @param reasons       pourquoi le cours est à réviser, vide sinon
 * @param answers       réponses évaluées en tout
 * @param recentAnswers réponses prises en compte pour la réussite : les vingt dernières au plus
 * @param recentPoints  points obtenus sur ces réponses
 * @param practised     un exercice réussi, ou un examen à la moyenne
 * @param spacedDays    jours entre la première et la dernière bonne réponse, nul sans bonne réponse
 * @param lateCards     cartes en retard de plus de sept jours
 * @param lastTraining  jour de la dernière réponse évaluée ou de la dernière carte révisée, ou nul
 * @param strong        point fort
 * @param weak          lacune
 */
record Standing(Status status, List<Reason> reasons, int answers, int recentAnswers, double recentPoints, boolean practised,
        Integer spacedDays, int lateCards, LocalDate lastTraining, boolean strong, boolean weak) {

    enum Reason {
        LOW_SUCCESS, LATE_CARDS, LONG_AGO
    }

    static final int RECENT = 20;
    static final double LOW = 0.6;
    static final double HIGH = 0.85;
    static final int SPACED_DAYS = 7;
    static final int LONG_AGO_DAYS = 30;
    /** Réponses nécessaires avant de parler de lacune ou de point fort. */
    static final int WEAK_FROM = 5;
    static final int STRONG_FROM = 10;

    /**
     * @param studied    au moins un moment de travail enregistré
     * @param lastReview jour de la dernière carte révisée, ou nul
     */
    static Standing of(List<Evaluation> evaluations, boolean studied, int lateCards, LocalDate lastReview, LocalDate today,
            ZoneId zone) {
        List<Evaluation> recent = evaluations.stream().sorted(Comparator.comparing(Evaluation::at).reversed()).limit(RECENT).toList();
        double points = recent.stream().mapToDouble(Evaluation::score).sum();
        boolean practised = evaluations.stream()
                .anyMatch(e -> e.passedExam() || e.skill() == Skill.EXERCISE && e.score() == 1);
        List<LocalDate> right = evaluations.stream().filter(e -> e.score() == 1).map(e -> day(e.at(), zone)).sorted().toList();
        Integer spaced = right.isEmpty() ? null : (int) ChronoUnit.DAYS.between(right.getFirst(), right.getLast());
        LocalDate last = Stream.of(recent.isEmpty() ? null : day(recent.getFirst().at(), zone), lastReview)
                .filter(Objects::nonNull).max(Comparator.naturalOrder()).orElse(null);
        boolean low = points < LOW * recent.size();
        boolean high = !recent.isEmpty() && points >= HIGH * recent.size();

        List<Reason> reasons = new ArrayList<>();
        Status status;
        if (evaluations.isEmpty() && !studied && lastReview == null) {
            status = Status.NOT_STARTED;
        } else if (evaluations.size() < RECENT) {
            status = Status.IN_PROGRESS;
        } else {
            if (low) {
                reasons.add(Reason.LOW_SUCCESS);
            }
            if (lateCards > 0) {
                reasons.add(Reason.LATE_CARDS);
            }
            if (last.isBefore(today.minusDays(LONG_AGO_DAYS))) {
                reasons.add(Reason.LONG_AGO);
            }
            if (!reasons.isEmpty()) {
                status = Status.TO_REVIEW;
            } else if (high && practised && spaced >= SPACED_DAYS) {
                status = Status.MASTERED;
            } else {
                status = Status.CONSOLIDATING;
            }
        }
        return new Standing(status, reasons, evaluations.size(), recent.size(), points, practised, spaced, lateCards, last,
                high && recent.size() >= STRONG_FROM, low && recent.size() >= WEAK_FROM);
    }

    private static LocalDate day(Instant at, ZoneId zone) {
        return at.atZone(zone).toLocalDate();
    }
}
