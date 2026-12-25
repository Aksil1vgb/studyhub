package fr.studyhub.flashcard;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class FsrsTest {

    private static final LocalDate START = LocalDate.of(2026, 1, 1);

    /**
     * Valeurs calculées avec l'implémentation de référence ts-fsrs 5.4.2 (FSRS-6), réglages par défaut.
     * Une révision s'écrit « jours écoulés:note ».
     */
    @ParameterizedTest
    @CsvSource(textBlock = """
            0:3 2:3 11:3 46:3,          162.8622, 2.0975
            0:1 0:3 1:3 3:2 5:4,        18.8438,  6.7691
            0:4 8:1 0:1 0:3 1:3,        1.5010,   8.9805
            0:2 1:2 2:1 0:2 1:4 40:3,   11.0426,  8.9898
            0:3 10:1 1:1 1:1 1:3 0:4,   0.9106,   9.5642
            """)
    void suitLImplementationDeReference(String history, double stability, double difficulty) {
        Fsrs.Memory memory = null;
        for (String review : history.split(" ")) {
            String[] parts = review.split(":");
            memory = Fsrs.next(memory, Long.parseLong(parts[0]), Rating.of(Integer.parseInt(parts[1])));
        }
        assertThat(memory.stability()).isCloseTo(stability, within(0.0001));
        assertThat(memory.difficulty()).isCloseTo(difficulty, within(0.0001));
    }

    @Test
    void uneCarteOublieeRevientLeJourMeme() {
        assertThat(replay(Rating.AGAIN).dueOn()).isEqualTo(START);
        assertThat(replay(Rating.HARD).dueOn()).isEqualTo(START.plusDays(1));
        assertThat(replay(Rating.EASY).dueOn()).isEqualTo(START.plusDays(8));
    }

    @Test
    void uneNotionDifficileRevientPlusSouvent() {
        assertThat(replay(Rating.AGAIN, Rating.GOOD).dueOn()).isBefore(replay(Rating.GOOD, Rating.GOOD).dueOn());
    }

    @Test
    void jamaisPlusDUnAn() {
        List<Fsrs.Review> reviews = new ArrayList<>();
        LocalDate day = START;
        for (int i = 0; i < 12; i++) {
            reviews.add(new Fsrs.Review(day, Rating.EASY));
            LocalDate next = Fsrs.replay(reviews).dueOn();
            assertThat(next).isBetween(day.plusDays(1), day.plusDays(Fsrs.MAX_DAYS));
            day = next;
        }
        assertThat(day).isAfter(START.plusYears(5));
    }

    @Test
    void uneHorlogeReculeeNeComptePasCommeDuTemps() {
        var schedule = Fsrs.replay(List.of(new Fsrs.Review(START, Rating.GOOD),
                new Fsrs.Review(START.minusDays(1), Rating.GOOD)));
        assertThat(schedule.dueOn()).isAfter(START);
    }

    private static Fsrs.Schedule replay(Rating... ratings) {
        return Fsrs.replay(Arrays.stream(ratings).map(rating -> new Fsrs.Review(START, rating)).toList());
    }
}
