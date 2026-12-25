package fr.studyhub.exercise;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

import jakarta.validation.Valid;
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

@Tag(name = "Exercices")
@RestController
@RequestMapping("/api")
class ExerciseController {

    // PostgreSQL refuse le caractère NUL dans un texte.
    private static final String NO_NUL = "[^\\x00]*";
    private static final String BAD_CHARACTER = "Caractère non pris en charge.";
    private static final int LONG = 20_000;
    private static final String TOO_LONG = "20 000 caractères au maximum.";

    /** D'où vient la correction : de l'enseignant, d'un modèle, d'un calcul de StudyHub ou de la personne. */
    enum CorrectionKind {
        TEACHER, AI, COMPUTED, USER;

        /** Nul sans correction. */
        static CorrectionKind of(Exercise exercise) {
            if (exercise.correction() != null) {
                return TEACHER;
            }
            if (exercise.guide().solution().isEmpty()) {
                return null;
            }
            return switch (exercise.guideOrigin()) {
                case AI -> AI;
                case COMPUTED -> COMPUTED;
                case DOCUMENT, USER -> USER;
            };
        }
    }

    record Overview(List<Line> exercises, BackgroundJobs.State writing) {
    }

    /**
     * Exercice dans la liste, sans rien dévoiler.
     *
     * @param document   titre du document d'où vient l'énoncé, ou nul
     * @param started    un essai est en cours
     * @param lastResult résultat du dernier essai terminé si aucun n'est en cours, ou nul
     */
    record Line(UUID id, String title, Difficulty difficulty, List<String> notions, CorrectionKind correction, Origin origin,
            String document, Integer page, boolean discarded, boolean started, ExerciseResult lastResult, Instant lastAt) {

        static Line of(Exercise e, ExerciseStore.LastAttempt last) {
            return new Line(e.id(), e.title(), e.difficulty(), e.notions(), CorrectionKind.of(e), e.origin(),
                    e.source() == null ? null : e.source().title(), e.source() == null ? null : e.source().pageStart(),
                    e.discarded(), last != null && last.result() == null, last == null ? null : last.result(),
                    last == null ? null : last.at());
        }
    }

    /**
     * @param hasHint    un indice existe
     * @param correction correction disponible, ou nulle
     * @param hint       nul tant qu'il n'est pas demandé
     * @param solution   nulle tant que la correction n'est pas demandée
     * @param attempts   le plus récent d'abord
     * @param guiding    rédaction des aides, en cours ou dernière, ou nulle
     * @param reviewing  relecture de la réponse, en cours ou dernière, ou nulle
     */
    record ExerciseView(UUID id, UUID courseId, String title, String statement, Difficulty difficulty, List<String> notions,
            Origin origin, boolean edited, Source source, boolean discarded, boolean hasHint, CorrectionKind correction, String hint,
            Solution solution, List<ExerciseAttempt> attempts, BackgroundJobs.State guiding, BackgroundJobs.State reviewing) {

        static ExerciseView of(Exercise e, List<ExerciseAttempt> attempts, BackgroundJobs.State guiding,
                BackgroundJobs.State reviewing) {
            ExerciseAttempt last = attempts.isEmpty() ? null : attempts.getFirst();
            boolean revealed = last != null && last.revealedAt() != null;
            Exercise.Guide guide = e.guide();
            return new ExerciseView(e.id(), e.courseId(), e.title(), e.statement(), e.difficulty(), e.notions(), e.origin(),
                    e.edited(), e.source(), e.discarded(), !guide.hint().isEmpty(), CorrectionKind.of(e),
                    last != null && (last.hintSeen() || revealed) && !guide.hint().isEmpty() ? guide.hint() : null,
                    revealed ? Solution.of(e) : null,
                    attempts, guiding, reviewing);
        }
    }

    record DocumentsRequest(@NotEmpty(message = "Choisis au moins un document.") List<@NotNull UUID> documentIds) {
    }

    record ExerciseRequest(
            @NotBlank(message = "Donne un titre.") @Size(max = 300, message = "300 caractères au maximum.")
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String title,
            @NotBlank(message = "Écris l'énoncé.") @Size(max = LONG, message = TOO_LONG)
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String statement,
            Difficulty difficulty,
            @NotNull @Size(max = 10, message = "10 notions au maximum.") List<@NotNull @Size(max = 80,
                    message = "80 caractères au maximum par notion.") @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String> notions,
            @NotNull @Size(max = LONG, message = TOO_LONG) @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String hint,
            @NotNull @Size(max = LONG, message = TOO_LONG) @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String method,
            @NotNull @Size(max = LONG, message = TOO_LONG) @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String solution,
            @NotNull @Size(max = LONG, message = TOO_LONG) @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String mistakes) {

        List<String> cleanNotions() {
            return notions.stream().map(String::strip).filter(notion -> !notion.isEmpty()).distinct().toList();
        }

        Exercise.Guide guide() {
            return new Exercise.Guide(hint.strip(), method.strip(), solution.strip(), mistakes.strip());
        }
    }

    record DiscardRequest(boolean discarded) {
    }

    record AnswerRequest(@NotNull @Size(max = LONG, message = TOO_LONG)
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String answer) {
    }

    record ResultRequest(@NotNull ExerciseResult result) {
    }

    private final ExerciseService exercises;

    ExerciseController(ExerciseService exercises) {
        this.exercises = exercises;
    }

    @Operation(summary = "Exercices d'un cours, sans leur correction")
    @GetMapping("/courses/{courseId}/exercises")
    Overview overview(@PathVariable UUID courseId) {
        return exercises.overview(courseId);
    }

    /** Récupère les énoncés des documents et la correction de l'enseignant, sans modèle. */
    @Operation(summary = "Récupère les énoncés et corrections des documents validés")
    @PostMapping("/courses/{courseId}/exercises/collection")
    ExerciseCollector.Result collect(@PathVariable UUID courseId, @Valid @RequestBody DocumentsRequest body) {
        return exercises.collect(courseId, body.documentIds());
    }

    /** Fait écrire de nouveaux exercices, ce qui peut durer plusieurs minutes. */
    @Operation(summary = "Demande de nouveaux exercices au modèle local")
    @PostMapping("/courses/{courseId}/exercises/writing")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void write(@PathVariable UUID courseId, @Valid @RequestBody DocumentsRequest body) {
        exercises.write(courseId, body.documentIds());
    }

    @Operation(summary = "Arrête cette rédaction")
    @DeleteMapping("/courses/{courseId}/exercises/writing")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stopWriting(@PathVariable UUID courseId) {
        exercises.stopWriting(courseId);
    }

    @Operation(summary = "Ajoute un exercice écrit à la main")
    @PostMapping("/courses/{courseId}/exercises")
    @ResponseStatus(HttpStatus.CREATED)
    Exercise add(@PathVariable UUID courseId, @Valid @RequestBody ExerciseRequest body) {
        return exercises.add(courseId, body, Origin.USER);
    }

    /** L'interface tire l'exercice et le corrige avec les mêmes calculs que les visuels : elle l'envoie complet. */
    @Operation(summary = "Ajoute un exercice calculé par StudyHub, sans modèle")
    @PostMapping("/courses/{courseId}/exercises/computed")
    @ResponseStatus(HttpStatus.CREATED)
    Exercise addComputed(@PathVariable UUID courseId, @Valid @RequestBody ExerciseRequest body) {
        return exercises.add(courseId, body, Origin.COMPUTED);
    }

    @Operation(summary = "Un exercice. La correction n'est donnée qu'une fois demandée")
    @GetMapping("/exercises/{id}")
    ExerciseView exercise(@PathVariable UUID id) {
        return exercises.view(id);
    }

    /** Avec la correction : à ne lire que pour modifier l'exercice. */
    @Operation(summary = "Exercice complet, correction comprise, pour le modifier")
    @GetMapping("/exercises/{id}/complete")
    Exercise complete(@PathVariable UUID id) {
        return exercises.complete(id);
    }

    @Operation(summary = "Modifie un exercice")
    @PutMapping("/exercises/{id}")
    Exercise update(@PathVariable UUID id, @Valid @RequestBody ExerciseRequest body) {
        return exercises.update(id, body);
    }

    @Operation(summary = "Écarte ou reprend un exercice")
    @PutMapping("/exercises/{id}/discarded")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void discard(@PathVariable UUID id, @Valid @RequestBody DiscardRequest body) {
        exercises.discard(id, body.discarded());
    }

    /** Retire la correction retrouvée dans un document : ce n'est pas la bonne. */
    @Operation(summary = "Retire une correction qui n'est pas la bonne")
    @DeleteMapping("/exercises/{id}/correction")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void refuseCorrection(@PathVariable UUID id) {
        exercises.refuseCorrection(id);
    }

    @Operation(summary = "Supprime un exercice")
    @DeleteMapping("/exercises/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        exercises.delete(id);
    }

    /** Fait rédiger indice, méthode, correction et erreurs classiques. */
    @Operation(summary = "Fait rédiger la méthode, l'indice et la correction manquante")
    @PostMapping("/exercises/{id}/guide")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void writeGuide(@PathVariable UUID id) {
        exercises.writeGuide(id);
    }

    @Operation(summary = "Arrête cette rédaction")
    @DeleteMapping("/exercises/{id}/guide")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stopGuide(@PathVariable UUID id) {
        exercises.stopGuide(id);
    }

    @Operation(summary = "Enregistre la réponse rédigée")
    @PutMapping("/exercises/{id}/answer")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void answer(@PathVariable UUID id, @Valid @RequestBody AnswerRequest body) {
        exercises.answer(id, body.answer());
    }

    @Operation(summary = "Demande l'indice")
    @PostMapping("/exercises/{id}/hint")
    ExerciseView hint(@PathVariable UUID id) {
        exercises.hint(id);
        return exercises.view(id);
    }

    /** Fait relire la réponse par un modèle, sans dévoiler la correction. */
    @Operation(summary = "Fait relire la réponse, sans dévoiler la correction")
    @PostMapping("/exercises/{id}/review")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void review(@PathVariable UUID id) {
        exercises.review(id);
    }

    @Operation(summary = "Arrête cette relecture")
    @DeleteMapping("/exercises/{id}/review")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stopReview(@PathVariable UUID id) {
        exercises.stopReview(id);
    }

    /** Affiche la correction. La réponse ne change plus ensuite. */
    @Operation(summary = "Demande la correction")
    @PostMapping("/exercises/{id}/correction")
    ExerciseView reveal(@PathVariable UUID id) {
        exercises.reveal(id);
        return exercises.view(id);
    }

    @Operation(summary = "Enregistre le résultat de l'essai")
    @PostMapping("/exercises/{id}/result")
    ExerciseView finish(@PathVariable UUID id, @Valid @RequestBody ResultRequest body) {
        exercises.finish(id, body.result());
        return exercises.view(id);
    }

    /** Commence un nouvel essai, et cache à nouveau la correction. */
    @Operation(summary = "Commence un nouvel essai")
    @PostMapping("/exercises/{id}/attempts")
    ExerciseView restart(@PathVariable UUID id) {
        exercises.restart(id);
        return exercises.view(id);
    }
}
