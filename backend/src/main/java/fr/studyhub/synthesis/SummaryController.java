package fr.studyhub.synthesis;

import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.ai.BackgroundJobs;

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

@Tag(name = "Synthèse")
@RestController
@RequestMapping("/api")
class SummaryController {

    /** {@code writing} : rédaction en cours ou dernière rédaction, nulle s'il n'y en a pas eu depuis le démarrage. */
    record SummaryView(List<SummaryPoint> points, BackgroundJobs.State writing) {
    }

    record PointRequest(@NotNull SummarySection section,
            @NotBlank(message = "Écris le contenu de ce point.")
            @Size(max = 10_000, message = "10 000 caractères au maximum.")
            @Pattern(regexp = "[^\\x00]*", message = "Caractère non pris en charge.") String content) {
    }

    record ArrangementRequest(@NotNull SummarySection section, @NotNull List<@NotNull UUID> ids) {
    }

    record WritingRequest(@NotEmpty(message = "Choisis au moins un document.") List<@NotNull UUID> documentIds) {
    }

    private final SummaryService summaries;

    SummaryController(SummaryService summaries) {
        this.summaries = summaries;
    }

    @Operation(summary = "Synthèse d'un cours")
    @GetMapping("/courses/{courseId}/summary")
    SummaryView get(@PathVariable UUID courseId) {
        return summaries.get(courseId);
    }

    /** Lance la rédaction, qui peut durer plusieurs minutes. */
    @Operation(summary = "Demande une synthèse au modèle local")
    @PostMapping("/courses/{courseId}/summary/writing")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void write(@PathVariable UUID courseId, @Valid @RequestBody WritingRequest body) {
        summaries.write(courseId, body.documentIds());
    }

    @Operation(summary = "Arrête cette rédaction")
    @DeleteMapping("/courses/{courseId}/summary/writing")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stop(@PathVariable UUID courseId) {
        summaries.stop(courseId);
    }

    @Operation(summary = "Ajoute un point écrit à la main")
    @PostMapping("/courses/{courseId}/summary/points")
    @ResponseStatus(HttpStatus.CREATED)
    SummaryPoint add(@PathVariable UUID courseId, @Valid @RequestBody PointRequest body) {
        return summaries.add(courseId, body.section(), body.content());
    }

    @Operation(summary = "Enregistre l'ordre des points")
    @PutMapping("/courses/{courseId}/summary/arrangement")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void arrange(@PathVariable UUID courseId, @Valid @RequestBody ArrangementRequest body) {
        summaries.arrange(courseId, body.section(), body.ids());
    }

    @Operation(summary = "Modifie un point")
    @PutMapping("/summary-points/{id}")
    SummaryPoint update(@PathVariable UUID id, @Valid @RequestBody PointRequest body) {
        return summaries.update(id, body.section(), body.content());
    }

    @Operation(summary = "Supprime un point")
    @DeleteMapping("/summary-points/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        summaries.delete(id);
    }
}
