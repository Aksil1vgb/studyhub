package fr.studyhub.quiz;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "QCM")
@RestController
@RequestMapping("/api")
class QuizController {

    // PostgreSQL refuse le caractère NUL dans un texte.
    private static final String NO_NUL = "[^\\x00]*";
    private static final String BAD_CHARACTER = "Caractère non pris en charge.";
    private static final String TOO_LONG = "2 000 caractères au maximum.";

    /**
     * @param questions questions qui peuvent être posées, par niveau
     * @param mistakes  questions dont la dernière réponse était fausse
     * @param writing   rédaction en cours ou dernière rédaction, nulle s'il n'y en a pas eu
     */
    record Overview(Map<Level, Integer> questions, int mistakes, List<Attempt.Summary> attempts, BackgroundJobs.State writing) {
    }

    record AttemptView(UUID id, UUID courseId, boolean immediate, Instant startedAt, Instant finishedAt, List<QuestionView> items) {

        static AttemptView of(Attempt attempt) {
            return new AttemptView(attempt.id(), attempt.courseId(), attempt.immediate(), attempt.startedAt(),
                    attempt.finishedAt(), attempt.items().stream().map(item -> QuestionView.of(item.number(),
                            item.questionId(), item.content(), item.chosen(), item.correct())).toList());
        }
    }

    record ChoiceRequest(
            @NotBlank(message = "Un choix est vide.") @Size(max = 2000, message = TOO_LONG)
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String text,
            boolean correct,
            @NotNull @Size(max = 2000, message = TOO_LONG)
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String explanation) {
    }

    record QuestionRequest(@NotNull Level level,
            @NotBlank(message = "Écris la question.") @Size(max = 2000, message = TOO_LONG)
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String statement,
            @NotNull @Size(min = 2, max = 6, message = "Entre 2 et 6 choix.") List<@Valid @NotNull ChoiceRequest> choices) {

        List<Choice> toChoices() {
            return choices.stream().map(c -> new Choice(c.text(), c.correct(), c.explanation())).toList();
        }
    }

    record DiscardRequest(boolean discarded) {
    }

    record WritingRequest(@NotEmpty(message = "Choisis au moins un document.") List<@NotNull UUID> documentIds) {
    }

    /** {@code mistakes} : seulement les dernières erreurs. {@code attemptId} : seulement les questions de cette série, ou nul. */
    record StartRequest(@NotEmpty(message = "Choisis au moins un niveau.") Set<@NotNull Level> levels,
            @Min(1) @Max(50) int count, boolean immediate, boolean mistakes, UUID attemptId) {
    }

    record AnswerRequest(@NotEmpty(message = "Choisis une réponse.") @Size(max = 6) List<@NotNull Integer> chosen) {
    }

    private final QuizService quiz;

    QuizController(QuizService quiz) {
        this.quiz = quiz;
    }

    @Operation(summary = "Questions disponibles et tentatives d'un cours")
    @GetMapping("/courses/{courseId}/quiz")
    Overview overview(@PathVariable UUID courseId) {
        return quiz.overview(courseId);
    }

    /** Lance la rédaction de questions, qui peut durer plusieurs minutes. */
    @Operation(summary = "Demande des questions au modèle local")
    @PostMapping("/courses/{courseId}/quiz/writing")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void write(@PathVariable UUID courseId, @Valid @RequestBody WritingRequest body) {
        quiz.write(courseId, body.documentIds());
    }

    @Operation(summary = "Arrête cette rédaction")
    @DeleteMapping("/courses/{courseId}/quiz/writing")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stop(@PathVariable UUID courseId) {
        quiz.stop(courseId);
    }

    /** Avec les réponses : à ne montrer que pour gérer les questions. */
    @Operation(summary = "Questions d'un cours avec leurs réponses, pour les modifier")
    @GetMapping("/courses/{courseId}/quiz/questions")
    List<QuizQuestion> questions(@PathVariable UUID courseId) {
        return quiz.questions(courseId);
    }

    @Operation(summary = "Ajoute une question écrite à la main")
    @PostMapping("/courses/{courseId}/quiz/questions")
    @ResponseStatus(HttpStatus.CREATED)
    QuizQuestion add(@PathVariable UUID courseId, @Valid @RequestBody QuestionRequest body) {
        return quiz.add(courseId, body.level(), body.statement(), body.toChoices());
    }

    @Operation(summary = "Modifie une question")
    @PutMapping("/quiz/questions/{id}")
    QuizQuestion update(@PathVariable UUID id, @Valid @RequestBody QuestionRequest body) {
        return quiz.update(id, body.level(), body.statement(), body.toChoices());
    }

    @Operation(summary = "Écarte ou reprend une question")
    @PutMapping("/quiz/questions/{id}/discarded")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void discard(@PathVariable UUID id, @Valid @RequestBody DiscardRequest body) {
        quiz.discard(id, body.discarded());
    }

    @Operation(summary = "Supprime une question")
    @DeleteMapping("/quiz/questions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        quiz.delete(id);
    }

    @Operation(summary = "Commence une tentative")
    @PostMapping("/courses/{courseId}/quiz/attempts")
    @ResponseStatus(HttpStatus.CREATED)
    AttemptView start(@PathVariable UUID courseId, @Valid @RequestBody StartRequest body) {
        return AttemptView.of(quiz.start(courseId,
                new QuizStore.Selection(body.levels(), body.count(), body.mistakes(), body.attemptId()), body.immediate()));
    }

    @Operation(summary = "Une tentative, sans les réponses pas encore corrigées")
    @GetMapping("/quiz/attempts/{id}")
    AttemptView attempt(@PathVariable UUID id) {
        return AttemptView.of(quiz.attempt(id));
    }

    /** Avec la correction à la fin, une réponse peut encore changer. */
    @Operation(summary = "Enregistre une réponse")
    @PutMapping("/quiz/attempts/{id}/answers/{number}")
    AttemptView answer(@PathVariable UUID id, @PathVariable int number, @Valid @RequestBody AnswerRequest body) {
        return AttemptView.of(quiz.answer(id, number, body.chosen()));
    }

    @Operation(summary = "Termine la tentative et donne le score")
    @PostMapping("/quiz/attempts/{id}/finish")
    AttemptView finish(@PathVariable UUID id) {
        return AttemptView.of(quiz.finish(id));
    }

    @Operation(summary = "Supprime une tentative")
    @DeleteMapping("/quiz/attempts/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void abandon(@PathVariable UUID id) {
        quiz.abandon(id);
    }
}
