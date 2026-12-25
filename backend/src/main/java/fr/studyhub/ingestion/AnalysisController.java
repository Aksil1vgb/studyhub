package fr.studyhub.ingestion;

import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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

@Tag(name = "Analyse des documents")
@RestController
@RequestMapping("/api")
class AnalysisController {

    record PageRequest(@NotNull @Size(max = 6_000_000, message = "Ce texte est trop long.") String content) {
    }

    record SectionRequest(@Min(1) @Max(OutlineDetector.MAX_LEVEL) int level,
            @NotBlank(message = "Donne un titre à chaque partie.")
            @Size(max = 300, message = "300 caractères au maximum.") String title,
            @Min(value = 1, message = "La première page porte le numéro 1.") int page) {
    }

    record OutlineRequest(@NotNull @Size(max = 1000) List<@Valid SectionRequest> sections) {
    }

    record ItemRequest(@NotNull ItemType type,
            @NotBlank(message = "Donne un titre au passage.")
            @Size(max = 300, message = "300 caractères au maximum.") String title,
            @NotBlank(message = "Recopie le texte du passage.")
            @Size(max = 20_000, message = "20 000 caractères au maximum.") String content,
            @Min(value = 1, message = "La première page porte le numéro 1.") int page, ItemView.Status status) {
    }

    record Validated(int documents) {
    }

    private final AnalysisService analyses;

    AnalysisController(AnalysisService analyses) {
        this.analyses = analyses;
    }

    /** État de l'analyse de tous les documents. */
    @Operation(summary = "État de l'analyse de tous les documents")
    @GetMapping("/analyses")
    List<AnalysisView> list() {
        return analyses.list();
    }

    @Operation(summary = "Valide toutes les analyses relues d'un cours")
    @PostMapping("/courses/{courseId}/analyses/validate")
    Validated validateCourse(@PathVariable UUID courseId) {
        return new Validated(analyses.validateCourse(courseId));
    }

    @Operation(summary = "Plan et passages repérés dans un document")
    @GetMapping("/documents/{id}/analysis")
    AnalysisService.Details get(@PathVariable UUID id) {
        return analyses.get(id);
    }

    @Operation(summary = "Valide l'analyse d'un document")
    @PostMapping("/documents/{id}/analysis/validate")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void validate(@PathVariable UUID id) {
        analyses.validate(id);
    }

    /** Recommence l'analyse et efface les corrections. */
    @Operation(summary = "Relance l'analyse")
    @PostMapping("/documents/{id}/analysis/restart")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void restart(@PathVariable UUID id) {
        analyses.restart(id);
    }

    @Operation(summary = "Texte d'une page")
    @GetMapping("/documents/{id}/analysis/pages/{number}")
    PageView page(@PathVariable UUID id, @PathVariable int number) {
        return analyses.page(id, number);
    }

    @Operation(summary = "Corrige le texte d'une page")
    @PutMapping("/documents/{id}/analysis/pages/{number}")
    PageView editPage(@PathVariable UUID id, @PathVariable int number, @Valid @RequestBody PageRequest body) {
        return analyses.editPage(id, number, body.content());
    }

    @Operation(summary = "Remplace le plan")
    @PutMapping("/documents/{id}/analysis/sections")
    List<Section> replaceSections(@PathVariable UUID id, @Valid @RequestBody OutlineRequest body) {
        return analyses.replaceSections(id,
                body.sections().stream().map(s -> new Section(s.level(), s.title(), s.page())).toList());
    }

    @Operation(summary = "Ajoute un passage")
    @PostMapping("/documents/{id}/analysis/items")
    @ResponseStatus(HttpStatus.CREATED)
    ItemView addItem(@PathVariable UUID id, @Valid @RequestBody ItemRequest body) {
        return analyses.addItem(id, body.type(), body.title(), body.content(), body.page());
    }

    @Operation(summary = "Corrige, accepte ou refuse un passage")
    @PutMapping("/documents/{id}/analysis/items/{itemId}")
    ItemView updateItem(@PathVariable UUID id, @PathVariable UUID itemId, @Valid @RequestBody ItemRequest body) {
        return analyses.updateItem(id, itemId, body.type(), body.title(), body.content(), body.page(),
                body.status() == null ? ItemView.Status.VALIDATED : body.status());
    }

    @Operation(summary = "Supprime un passage")
    @DeleteMapping("/documents/{id}/analysis/items/{itemId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteItem(@PathVariable UUID id, @PathVariable UUID itemId) {
        analyses.deleteItem(id, itemId);
    }

    /** Lance en arrière-plan la recherche de passages par le modèle local par défaut. */
    @Operation(summary = "Demande au modèle local d'autres passages")
    @PostMapping("/documents/{id}/analysis/search")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void search(@PathVariable UUID id) {
        analyses.search(id);
    }

    @Operation(summary = "Arrête cette recherche")
    @PostMapping("/documents/{id}/analysis/search/stop")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stopSearch(@PathVariable UUID id) {
        analyses.stopSearch(id);
    }

    /** PDF à afficher : l'original, ou la conversion d'un DOCX ou d'un PPTX. */
    @Operation(summary = "PDF à afficher, converti si le document est un DOCX ou un PPTX")
    @GetMapping("/documents/{id}/pdf")
    ResponseEntity<Resource> pdf(@PathVariable UUID id) {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).body(new FileSystemResource(analyses.pdf(id)));
    }
}
