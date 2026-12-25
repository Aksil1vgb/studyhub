package fr.studyhub.progress;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import fr.studyhub.resource.Evaluation;
import fr.studyhub.resource.Skill;

import org.junit.jupiter.api.Test;

/** Règles de statut validées avec la conception. */
class StandingTest {

    private static final ZoneId PARIS = ZoneId.of("Europe/Paris");
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 24);
    private static final UUID COURSE = UUID.randomUUID();

    @Test
    void lireNeSuffitPas() {
        assertThat(standing(List.of(), false, 0).status()).isEqualTo(Status.NOT_STARTED);
        assertThat(standing(List.of(), true, 0).status()).isEqualTo(Status.IN_PROGRESS);
        assertThat(standing(answers(19, 19, 0), true, 0).status()).isEqualTo(Status.IN_PROGRESS);
    }

    @Test
    void seulesLesVingtDernieresReponsesComptent() {
        List<Evaluation> evaluations = new ArrayList<>(answers(30, 0, 10));
        evaluations.addAll(answers(20, 12, 1));

        Standing standing = standing(evaluations, true, 0);

        assertThat(standing.answers()).isEqualTo(50);
        assertThat(standing.recentAnswers()).isEqualTo(20);
        assertThat(standing.recentPoints()).isEqualTo(12);
        assertThat(standing.status()).isEqualTo(Status.CONSOLIDATING);
    }

    @Test
    void ditPourquoiUnCoursEstAReviser() {
        assertThat(standing(answers(20, 11, 1), true, 0).reasons()).containsExactly(Standing.Reason.LOW_SUCCESS);
        assertThat(standing(answers(20, 20, 1), true, 1).reasons()).containsExactly(Standing.Reason.LATE_CARDS);
        assertThat(standing(answers(20, 20, 31), true, 0).reasons()).containsExactly(Standing.Reason.LONG_AGO);
        assertThat(standing(answers(20, 20, 30), true, 0).status()).isEqualTo(Status.CONSOLIDATING);
        // Une carte révisée récemment compte comme un entraînement.
        assertThat(Standing.of(answers(20, 20, 31), true, 0, TODAY.minusDays(2), TODAY, PARIS).status())
                .isEqualTo(Status.CONSOLIDATING);
    }

    @Test
    void maitriseDemandeLesTroisConditions() {
        Evaluation exercise = new Evaluation(COURSE, UUID.randomUUID(), Skill.EXERCISE, "Exercice", 1, false, daysAgo(8));
        Evaluation exam = new Evaluation(COURSE, UUID.randomUUID(), Skill.REASONING, "Question", 0, true, daysAgo(8));

        // Tout juste, mais le même jour, puis espacé sans exercice ni examen.
        assertThat(standing(answers(20, 20, 1), true, 0).status()).isEqualTo(Status.CONSOLIDATING);
        assertThat(standing(with(answers(1, 1, 8), answers(20, 20, 1)), true, 0).status()).isEqualTo(Status.CONSOLIDATING);

        assertThat(standing(with(List.of(exercise), answers(20, 17, 1)), true, 0).status()).isEqualTo(Status.MASTERED);
        assertThat(standing(with(List.of(exercise), answers(20, 16, 1)), true, 0).status()).isEqualTo(Status.CONSOLIDATING);
        assertThat(standing(with(List.of(exam), with(answers(1, 1, 8), answers(20, 17, 1))), true, 0).status())
                .isEqualTo(Status.MASTERED);
        // Un exercice réussi en partie ne suffit pas.
        Evaluation partly = new Evaluation(COURSE, UUID.randomUUID(), Skill.EXERCISE, "Exercice", 0.5, false, daysAgo(8));
        assertThat(standing(with(List.of(partly), answers(20, 20, 1)), true, 0).status()).isEqualTo(Status.CONSOLIDATING);
    }

    @Test
    void lacunesEtPointsFortsAttendentAssezDeReponses() {
        assertThat(standing(answers(4, 0, 1), true, 0).weak()).isFalse();
        assertThat(standing(answers(5, 2, 1), true, 0).weak()).isTrue();
        assertThat(standing(answers(9, 9, 1), true, 0).strong()).isFalse();
        assertThat(standing(answers(10, 9, 1), true, 0).strong()).isTrue();
    }

    @Test
    void compteLesEchecsDepuisLaDerniereReussite() {
        UUID failed = UUID.randomUUID();
        UUID recovered = UUID.randomUUID();
        List<Evaluation> evaluations = List.of(answer(failed, 1, 9), answer(failed, 0, 5), answer(failed, 0, 3),
                answer(recovered, 0, 9), answer(recovered, 0, 8), answer(recovered, 1, 2));

        assertThat(ProgressService.misses(evaluations)).singleElement().satisfies(miss -> {
            assertThat(miss.itemId()).isEqualTo(failed);
            assertThat(miss.times()).isEqualTo(2);
        });
    }

    @Test
    void rangeLesReponsesParSemaineDuFuseau() {
        // Dimanche 20 décembre à 23 h 30 UTC : déjà lundi à Paris.
        Evaluation late = new Evaluation(COURSE, null, Skill.KNOWLEDGE, "Question", 1, false, Instant.parse("2026-12-20T23:30:00Z"));

        List<ProgressService.Week> weeks = ProgressService.weeks(List.of(late), List.of(), TODAY, PARIS);

        assertThat(weeks).hasSize(8);
        assertThat(weeks.getLast().start()).isEqualTo(LocalDate.of(2026, 12, 21));
        assertThat(weeks.getLast().answers()).isEqualTo(1);
    }

    private static Standing standing(List<Evaluation> evaluations, boolean studied, int lateCards) {
        return Standing.of(evaluations, studied, lateCards, null, TODAY, PARIS);
    }

    private static List<Evaluation> with(List<Evaluation> some, List<Evaluation> others) {
        List<Evaluation> all = new ArrayList<>(some);
        all.addAll(others);
        return all;
    }

    private static List<Evaluation> answers(int count, int right, int daysAgo) {
        List<Evaluation> answers = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            answers.add(answer(UUID.randomUUID(), i < right ? 1 : 0, daysAgo));
        }
        return answers;
    }

    private static Evaluation answer(UUID item, double score, int daysAgo) {
        return new Evaluation(COURSE, item, Skill.KNOWLEDGE, "Question", score, false, daysAgo(daysAgo));
    }

    private static Instant daysAgo(int days) {
        return TODAY.atTime(12, 0).atZone(PARIS).toInstant().minus(days, ChronoUnit.DAYS);
    }
}
