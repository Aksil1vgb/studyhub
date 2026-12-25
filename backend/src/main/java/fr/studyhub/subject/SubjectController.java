package fr.studyhub.subject;

import java.net.URI;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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

@Tag(name = "Matières")
@RestController
@RequestMapping("/api/subjects")
class SubjectController {

    /** Couleur et icône sont des clés dont l'interface choisit le rendu. */
    record SubjectRequest(
            @NotBlank(message = "Donne un nom à la matière.")
            @Size(max = 120, message = "120 caractères au maximum.") String name,
            @Size(max = 2000, message = "2 000 caractères au maximum.") String description,
            @NotNull(message = "Choisis une couleur.")
            @Pattern(regexp = "[a-z]{1,20}", message = "Couleur inconnue.") String color,
            @NotNull(message = "Choisis une icône.")
            @Pattern(regexp = "[a-z0-9-]{1,40}", message = "Icône inconnue.") String icon) {
    }

    record OrderRequest(@NotNull List<@NotNull UUID> ids) {
    }

    private final SubjectService subjects;

    SubjectController(SubjectService subjects) {
        this.subjects = subjects;
    }

    @Operation(summary = "Matières actives ou archivées")
    @GetMapping
    List<SubjectView> list(@RequestParam(defaultValue = "false") boolean archived) {
        return subjects.list(archived);
    }

    @Operation(summary = "Une matière")
    @GetMapping("/{id}")
    SubjectView get(@PathVariable UUID id) {
        return subjects.get(id);
    }

    @Operation(summary = "Crée une matière")
    @PostMapping
    ResponseEntity<SubjectView> create(@Valid @RequestBody SubjectRequest body) {
        SubjectView created = subjects.create(body.name(), body.description(), body.color(), body.icon());
        return ResponseEntity.created(URI.create("/api/subjects/" + created.id())).body(created);
    }

    @Operation(summary = "Modifie une matière")
    @PutMapping("/{id}")
    SubjectView update(@PathVariable UUID id, @Valid @RequestBody SubjectRequest body) {
        return subjects.update(id, body.name(), body.description(), body.color(), body.icon());
    }

    @Operation(summary = "Enregistre l'ordre des matières")
    @PutMapping("/order")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reorder(@Valid @RequestBody OrderRequest body) {
        subjects.reorder(body.ids());
    }

    @Operation(summary = "Archive une matière")
    @PostMapping("/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@PathVariable UUID id) {
        subjects.archive(id);
    }

    @Operation(summary = "Sort une matière des archives")
    @PostMapping("/{id}/restore")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void restore(@PathVariable UUID id) {
        subjects.restore(id);
    }

    @Operation(summary = "Supprime une matière et tout son contenu")
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        subjects.delete(id);
    }
}
