package fr.studyhub.visual;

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

@Tag(name = "Compréhension visuelle")
@RestController
@RequestMapping("/api")
class VisualController {

    // PostgreSQL refuse le caractère NUL dans un texte.
    private static final String NO_NUL = "[^\\x00]*";
    private static final String BAD_CHARACTER = "Caractère non pris en charge.";

    /** {@code writing} : recherche de visuels en cours ou dernière recherche, nulle s'il n'y en a pas eu. */
    record Visuals(List<Visual> visuals, BackgroundJobs.State writing) {
    }

    record VisualRequest(
            @NotBlank(message = "Donne un titre.") @Size(max = 200, message = "200 caractères au maximum.")
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String title,
            @NotNull @Size(max = 2000, message = "2 000 caractères au maximum.")
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String note,
            @NotNull(message = "Choisis une sorte de visuel.") VisualConfig config) {
    }

    record DiscardRequest(boolean discarded) {
    }

    record WritingRequest(@NotEmpty(message = "Choisis au moins un document.") List<@NotNull UUID> documentIds) {
    }

    private final VisualService visuals;

    VisualController(VisualService visuals) {
        this.visuals = visuals;
    }

    @Operation(summary = "Visuels d'un cours")
    @GetMapping("/courses/{courseId}/visuals")
    Visuals list(@PathVariable UUID courseId) {
        return visuals.list(courseId);
    }

    @Operation(summary = "Ajoute un visuel")
    @PostMapping("/courses/{courseId}/visuals")
    @ResponseStatus(HttpStatus.CREATED)
    Visual add(@PathVariable UUID courseId, @Valid @RequestBody VisualRequest body) {
        return visuals.add(courseId, body);
    }

    /** Fait chercher par un modèle ce qui gagne à être vu, ce qui peut durer plusieurs minutes. */
    @Operation(summary = "Demande au modèle local ce qui gagne à être vu")
    @PostMapping("/courses/{courseId}/visuals/writing")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void write(@PathVariable UUID courseId, @Valid @RequestBody WritingRequest body) {
        visuals.write(courseId, body.documentIds());
    }

    @Operation(summary = "Arrête cette recherche")
    @DeleteMapping("/courses/{courseId}/visuals/writing")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stop(@PathVariable UUID courseId) {
        visuals.stop(courseId);
    }

    @Operation(summary = "Un visuel")
    @GetMapping("/visuals/{id}")
    Visual get(@PathVariable UUID id) {
        return visuals.get(id);
    }

    @Operation(summary = "Modifie un visuel")
    @PutMapping("/visuals/{id}")
    Visual update(@PathVariable UUID id, @Valid @RequestBody VisualRequest body) {
        return visuals.update(id, body);
    }

    @Operation(summary = "Écarte ou reprend un visuel")
    @PutMapping("/visuals/{id}/discarded")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void discard(@PathVariable UUID id, @Valid @RequestBody DiscardRequest body) {
        visuals.discard(id, body.discarded());
    }

    @Operation(summary = "Supprime un visuel")
    @DeleteMapping("/visuals/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        visuals.delete(id);
    }
}
