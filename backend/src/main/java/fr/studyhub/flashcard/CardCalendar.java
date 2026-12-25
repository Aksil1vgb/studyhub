package fr.studyhub.flashcard;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Service;

/** Révisions prévues, pour les autres modules. Seules les cartes gardées comptent. */
@Service
public class CardCalendar {

    /**
     * @param fresh      jamais révisées
     * @param due        à revoir aujourd'hui, retards compris
     * @param late       en retard de plus de sept jours
     * @param lastReview jour de la dernière révision, ou nul
     */
    public record CourseCards(UUID courseId, int cards, int fresh, int due, int late, LocalDate lastReview) {
    }

    public record DayCards(LocalDate day, UUID courseId, int cards) {
    }

    private final FlashcardStore store;

    CardCalendar(FlashcardStore store) {
        this.store = store;
    }

    /** Un cours sans carte gardée est absent, comme ceux d'une matière archivée. */
    public List<CourseCards> byCourse(UUID ownerId, LocalDate today) {
        return store.byCourse(ownerId, today);
    }

    /** Cartes prévues d'aujourd'hui à {@code until} compris. Les retards comptent pour aujourd'hui. */
    public List<DayCards> planned(UUID ownerId, LocalDate today, LocalDate until) {
        return store.planned(ownerId, today, until);
    }
}
