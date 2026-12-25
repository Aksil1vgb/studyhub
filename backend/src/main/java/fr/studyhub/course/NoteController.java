package fr.studyhub.course;

import java.net.URI;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Notes")
@RestController
@RequestMapping("/api")
class NoteController {

    // PostgreSQL refuse le caractère NUL dans un texte.
    private static final String NO_NUL = "[^\\x00]*";

    record NoteRequest(
            @NotNull @Size(max = 200, message = "200 caractères au maximum.")
            @Pattern(regexp = NO_NUL, message = "Caractère non pris en charge.") String title,
            @NotNull @Size(max = 200_000, message = "Cette note est trop longue. Répartis-la en plusieurs notes.")
            @Pattern(regexp = NO_NUL, message = "Caractère non pris en charge.") String content,
            @NotNull Integer version) {
    }

    private final NoteService notes;

    NoteController(NoteService notes) {
        this.notes = notes;
    }

    @Operation(summary = "Notes d'un cours")
    @GetMapping("/courses/{courseId}/notes")
    List<NoteView> list(@PathVariable UUID courseId) {
        return notes.list(courseId);
    }

    @Operation(summary = "Notes modifiées récemment")
    @GetMapping("/notes/recent")
    List<NoteView> recent() {
        return notes.recent();
    }

    @Operation(summary = "Crée une note")
    @PostMapping("/courses/{courseId}/notes")
    ResponseEntity<NoteView> create(@PathVariable UUID courseId) {
        NoteView created = notes.create(courseId);
        return ResponseEntity.created(URI.create("/api/notes/" + created.id())).body(created);
    }

    @Operation(summary = "Modifie une note, si elle n'a pas changé entre-temps")
    @PutMapping("/notes/{id}")
    NoteView update(@PathVariable UUID id, @Valid @RequestBody NoteRequest body) {
        return notes.update(id, body.title(), body.content(), body.version());
    }

    @Operation(summary = "Supprime une note")
    @DeleteMapping("/notes/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        notes.delete(id);
    }
}
