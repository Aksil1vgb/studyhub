package fr.studyhub.flashcard;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import fr.studyhub.ai.Benchmark;
import fr.studyhub.ai.ModelCatalog;
import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.stereotype.Service;

@Service
class FlashcardService {

    private final FlashcardStore store;
    private final FlashcardWriter writer;
    private final FlashcardProperties properties;
    private final ValidatedText texts;
    private final CourseService courses;
    private final ModelCatalog models;
    private final Benchmark benchmark;
    private final CurrentUser currentUser;

    FlashcardService(FlashcardStore store, FlashcardWriter writer, FlashcardProperties properties, ValidatedText texts,
            CourseService courses, ModelCatalog models, Benchmark benchmark, CurrentUser currentUser) {
        this.store = store;
        this.writer = writer;
        this.properties = properties;
        this.texts = texts;
        this.courses = courses;
        this.models = models;
        this.benchmark = benchmark;
        this.currentUser = currentUser;
    }

    FlashcardController.Cards list(UUID courseId) {
        courses.get(courseId);
        var writing = writer.state(courseId);
        return new FlashcardController.Cards(store.list(currentUser.id(), courseId), writing);
    }

    void write(UUID courseId, List<UUID> documentIds) {
        courses.get(courseId);
        CourseMaterial material = CourseMaterial.of(courseId, documentIds, texts);
        benchmark.requireIdle();
        writer.start(currentUser.id(), courseId, material, models.requireDefault(currentUser.id()));
    }

    void stop(UUID courseId) {
        courses.get(courseId);
        writer.stop(courseId);
    }

    Flashcard add(UUID courseId, String question, String answer, String explanation) {
        courses.get(courseId);
        return store.get(currentUser.id(), store.insert(currentUser.id(), courseId, Origin.USER, null, question.strip(),
                answer.strip(), explanation.strip()));
    }

    Flashcard update(UUID id, String question, String answer, String explanation) {
        store.update(currentUser.id(), store.get(currentUser.id(), id), question.strip(), answer.strip(), explanation.strip());
        return store.get(currentUser.id(), id);
    }

    void sort(UUID courseId, List<UUID> ids, Flashcard.Status status) {
        courses.get(courseId);
        store.sort(currentUser.id(), courseId, ids, status);
    }

    void delete(UUID id) {
        store.delete(currentUser.id(), id);
    }

    /** {@code courseId} nul : tous les cours. {@code extra} : nouvelles cartes demandées en plus de la part du jour. */
    FlashcardController.Today today(UUID courseId, LocalDate day, int extra) {
        requireToday(day);
        if (courseId != null) {
            courses.get(courseId);
        }
        UUID owner = currentUser.id();
        // La part du jour vaut pour tous les cours ensemble.
        int started = store.counts(owner, null, day).startedToday();
        FlashcardStore.Counts counts = store.counts(owner, courseId, day);
        List<Flashcard> cards = new ArrayList<>(store.due(owner, courseId, day));
        cards.addAll(store.fresh(owner, courseId, Math.max(0, properties.newPerDay() - started) + extra));
        int offered = cards.size() - counts.due();
        Map<UUID, List<Fsrs.Review>> past = store.reviews(owner, cards.stream().map(Flashcard::id).toList());
        return new FlashcardController.Today(
                cards.stream().map(card -> question(card, past.getOrDefault(card.id(), List.of()), day)).toList(),
                counts.fresh() - offered, counts.reviewedToday(), counts.next());
    }

    FlashcardController.Question review(UUID id, int number, LocalDate day, Rating rating) {
        requireToday(day);
        UUID owner = currentUser.id();
        if (store.get(owner, id).status() != Flashcard.Status.KEPT) {
            throw new InvalidRequestException("Garde d'abord cette carte pour la réviser.");
        }
        store.review(owner, id, number, new Fsrs.Review(day, rating));
        return question(store.get(owner, id), store.reviews(owner, id), day);
    }

    /** Avec, pour chaque bouton, le nombre de jours avant la prochaine révision. */
    private FlashcardController.Question question(Flashcard card, List<Fsrs.Review> past, LocalDate day) {
        List<Integer> days = Arrays.stream(Rating.values()).map(rating -> {
            List<Fsrs.Review> reviews = new ArrayList<>(past);
            reviews.add(new Fsrs.Review(day, rating));
            return Fsrs.interval(Fsrs.replay(reviews).memory(), rating);
        }).toList();
        return new FlashcardController.Question(card, days);
    }

    private static void requireToday(LocalDate day) {
        if (Math.abs(ChronoUnit.DAYS.between(LocalDate.now(ZoneOffset.UTC), day)) > 1) {
            throw new InvalidRequestException("La date de cet ordinateur semble incorrecte.");
        }
    }
}
