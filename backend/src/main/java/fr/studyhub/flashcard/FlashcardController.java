package fr.studyhub.flashcard;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.ai.BackgroundJobs;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Flashcards")
@RestController
@RequestMapping("/api")
class FlashcardController {

    // PostgreSQL refuse le caractère NUL dans un texte.
    private static final String NO_NUL = "[^\\x00]*";
    private static final String BAD_CHARACTER = "Caractère non pris en charge.";
    private static final String TOO_LONG = "4 000 caractères au maximum.";

    /** {@code writing} : recherche de cartes en cours ou dernière recherche, nulle s'il n'y en a pas eu. */
    record Cards(List<Flashcard> cards, BackgroundJobs.State writing) {
    }

    /** {@code days} : jours avant la prochaine révision, pour « à revoir », « difficile », « bien » et « facile ». */
    record Question(Flashcard card, List<Integer> days) {
    }

    /**
     * @param waiting  nouvelles cartes gardées pour les jours suivants
     * @param reviewed cartes déjà révisées aujourd'hui
     * @param next     jour de la prochaine révision prévue, ou nul
     */
    record Today(List<Question> questions, int waiting, int reviewed, LocalDate next) {
    }

    record CardRequest(
            @NotBlank(message = "Écris la question.") @Size(max = 4000, message = TOO_LONG)
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String question,
            @NotBlank(message = "Écris la réponse.") @Size(max = 4000, message = TOO_LONG)
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String answer,
            @NotNull @Size(max = 4000, message = TOO_LONG)
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String explanation) {
    }

    record SortRequest(@NotEmpty List<@NotNull UUID> ids, boolean keep) {
    }

    record WritingRequest(@NotEmpty(message = "Choisis au moins un document.") List<@NotNull UUID> documentIds) {
    }

    /** {@code number} : rang de cette révision pour la carte, à partir de 1. */
    record ReviewRequest(@Min(1) int number, @NotNull LocalDate day, @NotNull Rating rating) {
    }

    private final FlashcardService flashcards;

    FlashcardController(FlashcardService flashcards) {
        this.flashcards = flashcards;
    }

    @Operation(summary = "Cartes d'un cours")
    @GetMapping("/courses/{courseId}/flashcards")
    Cards list(@PathVariable UUID courseId) {
        return flashcards.list(courseId);
    }

    @Operation(summary = "Ajoute une carte écrite à la main")
    @PostMapping("/courses/{courseId}/flashcards")
    @ResponseStatus(HttpStatus.CREATED)
    Flashcard add(@PathVariable UUID courseId, @Valid @RequestBody CardRequest body) {
        return flashcards.add(courseId, body.question(), body.answer(), body.explanation());
    }

    /** Garde ou écarte des cartes proposées. */
    @Operation(summary = "Garde ou écarte des cartes proposées")
    @PostMapping("/courses/{courseId}/flashcards/sorting")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void sort(@PathVariable UUID courseId, @Valid @RequestBody SortRequest body) {
        flashcards.sort(courseId, body.ids(), body.keep() ? Flashcard.Status.KEPT : Flashcard.Status.REJECTED);
    }

    /** Lance la recherche de cartes, qui peut durer plusieurs minutes. */
    @Operation(summary = "Demande des cartes au modèle local")
    @PostMapping("/courses/{courseId}/flashcards/writing")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void write(@PathVariable UUID courseId, @Valid @RequestBody WritingRequest body) {
        flashcards.write(courseId, body.documentIds());
    }

    @Operation(summary = "Arrête cette rédaction")
    @DeleteMapping("/courses/{courseId}/flashcards/writing")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stop(@PathVariable UUID courseId) {
        flashcards.stop(courseId);
    }

    @Operation(summary = "Modifie une carte")
    @PutMapping("/flashcards/{id}")
    Flashcard update(@PathVariable UUID id, @Valid @RequestBody CardRequest body) {
        return flashcards.update(id, body.question(), body.answer(), body.explanation());
    }

    @Operation(summary = "Supprime une carte")
    @DeleteMapping("/flashcards/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        flashcards.delete(id);
    }

    @Operation(summary = "Enregistre une révision et calcule la suivante")
    @PostMapping("/flashcards/{id}/reviews")
    @ResponseStatus(HttpStatus.CREATED)
    Question review(@PathVariable UUID id, @Valid @RequestBody ReviewRequest body) {
        return flashcards.review(id, body.number(), body.day(), body.rating());
    }

    /** {@code day} : jour vu par la personne. {@code courseId} absent : tous les cours. */
    @Operation(summary = "Cartes à réviser aujourd'hui")
    @GetMapping("/reviews")
    Today today(@RequestParam LocalDate day, @RequestParam(required = false) UUID courseId,
            @RequestParam(defaultValue = "0") @Min(0) @Max(100) int extra) {
        return flashcards.today(courseId, day, extra);
    }
}
