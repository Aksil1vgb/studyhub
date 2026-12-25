package fr.studyhub.document;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@Tag(name = "Documents")
@RestController
@RequestMapping("/api")
class DocumentController {

    record DocumentRequest(
            @NotNull UUID courseId,
            @NotBlank(message = "Donne un titre au document.")
            @Size(max = 200, message = "200 caractères au maximum.") String title,
            @NotNull DocumentRole role) {
    }

    record ReadingRequest(@Min(1) int page) {
    }

    private final DocumentCatalog catalog;
    private final DocumentImporter importer;
    private final FileStorage storage;

    DocumentController(DocumentCatalog catalog, DocumentImporter importer, FileStorage storage) {
        this.catalog = catalog;
        this.importer = importer;
        this.storage = storage;
    }

    @Operation(summary = "Documents d'un cours")
    @GetMapping("/courses/{courseId}/documents")
    List<DocumentView> list(@PathVariable UUID courseId) {
        return catalog.list(courseId);
    }

    /** Un fichier par requête : chacun réussit ou échoue séparément. */
    @Operation(summary = "Importe un fichier, reconnu d'après son contenu")
    @PostMapping(path = "/courses/{courseId}/documents", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<DocumentView> add(@PathVariable UUID courseId, @RequestParam DocumentRole role,
            @RequestParam MultipartFile file) throws IOException {
        try (InputStream content = file.getInputStream()) {
            DocumentView created = importer.importFile(courseId, role, file.getOriginalFilename(), content);
            return ResponseEntity.created(URI.create("/api/documents/" + created.id())).body(created);
        }
    }

    @Operation(summary = "Nombre de documents par cours")
    @GetMapping("/documents/counts")
    Map<UUID, Long> counts() {
        return catalog.countByCourse();
    }

    /** Documents ouverts récemment, pour reprendre la lecture. */
    @Operation(summary = "Documents ouverts récemment")
    @GetMapping("/documents/recent")
    List<DocumentView> recent() {
        return catalog.recent(5);
    }

    @Operation(summary = "Retient la dernière page lue")
    @PutMapping("/documents/{id}/reading")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void recordReading(@PathVariable UUID id, @Valid @RequestBody ReadingRequest body) {
        catalog.recordReading(id, body.page());
    }

    @Operation(summary = "Un document")
    @GetMapping("/documents/{id}")
    DocumentView get(@PathVariable UUID id) {
        return catalog.get(id);
    }

    @Operation(summary = "Renomme, reclasse ou déplace un document")
    @PutMapping("/documents/{id}")
    DocumentView update(@PathVariable UUID id, @Valid @RequestBody DocumentRequest body) {
        return catalog.update(id, body.courseId(), body.title(), body.role());
    }

    @Operation(summary = "Supprime un document et ses fichiers")
    @DeleteMapping("/documents/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        catalog.delete(id);
    }

    /** Fichier original, à l'octet près. Seul un PDF peut s'ouvrir dans le navigateur, le reste se télécharge. */
    @Operation(summary = "Fichier d'origine")
    @GetMapping("/documents/{id}/file")
    ResponseEntity<Resource> file(@PathVariable UUID id, @RequestParam(defaultValue = "false") boolean download) {
        DocumentCatalog.StoredFile file = catalog.file(id);
        boolean inline = file.format() == DocumentFormat.PDF && !download;
        ContentDisposition disposition = (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
                .filename(file.originalName(), StandardCharsets.UTF_8).build();
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .contentType(MediaType.parseMediaType(file.format().mediaType()))
                .body(new FileSystemResource(storage.path(file.versionId())));
    }

    /** Contenu d'un fichier TXT ou Markdown, converti en UTF-8. */
    @Operation(summary = "Texte d'un fichier TXT ou Markdown")
    @GetMapping("/documents/{id}/text")
    ResponseEntity<Resource> text(@PathVariable UUID id) throws IOException {
        DocumentCatalog.StoredFile file = catalog.file(id);
        if (!file.format().isText()) {
            return ResponseEntity.notFound().build();
        }
        String text = TextFile.read(storage.path(file.versionId()));
        return ResponseEntity.ok().contentType(new MediaType(MediaType.TEXT_PLAIN, StandardCharsets.UTF_8))
                .body(new ByteArrayResource(text.getBytes(StandardCharsets.UTF_8)));
    }
}
