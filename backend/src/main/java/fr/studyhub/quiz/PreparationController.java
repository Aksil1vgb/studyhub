package fr.studyhub.quiz;

import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "QCM")
@RestController
@RequestMapping("/api")
class PreparationController {

    /**
     * @param done    pages lues sur {@code total}, tous deux nuls hors de la lecture
     * @param message raison de l'attente ou de l'échec, ou nul
     */
    record Progress(UUID courseId, String title, PreparationStore.State state, int found, int done, int total, int skipped,
            String message) {
    }

    /** @param pages pages validées à lire, 0 s'il n'y en a aucune */
    record Candidate(UUID courseId, String title, int pages, int questions) {
    }

    record PreparationRequest(@NotEmpty(message = "Choisis au moins un cours.") @Size(max = 500) List<@NotNull UUID> courseIds) {
    }

    private final PreparationService preparation;

    PreparationController(PreparationService preparation) {
        this.preparation = preparation;
    }

    @Operation(summary = "Avancement de la préparation de plusieurs cours")
    @GetMapping("/quiz/preparation")
    List<Progress> progress() {
        return preparation.progress();
    }

    @Operation(summary = "Cours d'une matière dont les questions peuvent être préparées")
    @GetMapping("/subjects/{subjectId}/quiz/preparation")
    List<Candidate> candidates(@PathVariable UUID subjectId) {
        return preparation.candidates(subjectId);
    }

    /** Les cours s'ajoutent à la suite de ceux qui attendent déjà. */
    @Operation(summary = "Prépare les questions de plusieurs cours à la suite")
    @PostMapping("/quiz/preparation")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void add(@Valid @RequestBody PreparationRequest body) {
        preparation.add(body.courseIds());
    }

    @Operation(summary = "Arrête la préparation, ou efface son bilan si elle est finie")
    @DeleteMapping("/quiz/preparation")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stop() {
        preparation.stop();
    }
}
