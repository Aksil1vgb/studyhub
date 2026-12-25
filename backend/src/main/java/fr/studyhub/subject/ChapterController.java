package fr.studyhub.subject;

import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Chapitres")
@RestController
@RequestMapping("/api")
class ChapterController {

    record ChapterRequest(
            @NotBlank(message = "Donne un titre au chapitre.")
            @Size(max = 200, message = "200 caractères au maximum.") String title) {
    }

    record OrderRequest(@NotNull List<@NotNull UUID> ids) {
    }

    private final ChapterService chapters;

    ChapterController(ChapterService chapters) {
        this.chapters = chapters;
    }

    @Operation(summary = "Crée un chapitre")
    @PostMapping("/subjects/{subjectId}/chapters")
    @ResponseStatus(HttpStatus.CREATED)
    ChapterView create(@PathVariable UUID subjectId, @Valid @RequestBody ChapterRequest body) {
        return chapters.create(subjectId, body.title());
    }

    @Operation(summary = "Enregistre l'ordre des chapitres")
    @PutMapping("/subjects/{subjectId}/chapters/order")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reorder(@PathVariable UUID subjectId, @Valid @RequestBody OrderRequest body) {
        chapters.reorder(subjectId, body.ids());
    }

    @Operation(summary = "Renomme un chapitre")
    @PutMapping("/chapters/{id}")
    ChapterView rename(@PathVariable UUID id, @Valid @RequestBody ChapterRequest body) {
        return chapters.rename(id, body.title());
    }

    @Operation(summary = "Supprime un chapitre et garde ses cours")
    @DeleteMapping("/chapters/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        chapters.delete(id);
    }
}
