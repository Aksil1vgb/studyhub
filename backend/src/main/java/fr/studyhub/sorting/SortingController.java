package fr.studyhub.sorting;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;

import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.document.DocumentRole;
import fr.studyhub.ingestion.FileOpening;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Aide à ranger des fichiers. Rien n'est créé ici : l'interface crée ce que la personne a validé. */
@Tag(name = "Rangement")
@RestController
@RequestMapping("/api/sorting")
class SortingController {

    /**
     * @param text      début du fichier, vide s'il est illisible
     * @param alreadyIn cours qui contiennent déjà ce fichier
     */
    record Opening(String text, List<String> alreadyIn) {
    }

    record NamedText(@NotBlank @Size(max = 255) String name, @NotNull @Size(max = FileOpening.MAX_LENGTH) String text) {
    }

    /** @param subject matière de tous les fichiers, choisie par la personne, ou vide si le modèle doit la chercher */
    record SortingRequest(@Size(max = 120) String subject, @NotEmpty @Size(max = 50, message = "50 fichiers au maximum à la fois.")
            List<@Valid @NotNull NamedText> files) {
    }

    /**
     * Où ranger un fichier. Un nom qui existe déjà est écrit comme dans StudyHub.
     *
     * @param chapter vide si le cours n'a pas de chapitre
     * @param course  vide si le modèle n'a pas trouvé de titre utilisable, par exemple « TD 1 »
     */
    record Proposal(String subject, String chapter, String course, DocumentRole role) {
    }

    /**
     * @param job       travail du modèle, nul s'il n'a rien fait depuis le démarrage
     * @param proposals dans l'ordre des fichiers, nul pour celui que le modèle n'a pas su ranger
     */
    record Sorting(BackgroundJobs.State job, List<Proposal> proposals) {
    }

    private final SortingService sorting;

    SortingController(SortingService sorting) {
        this.sorting = sorting;
    }

    @Operation(summary = "Lit le début d'un fichier, sans l'enregistrer")
    @PostMapping(path = "/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    Opening open(@RequestParam MultipartFile file) throws IOException, InterruptedException {
        try (InputStream content = file.getInputStream()) {
            return sorting.open(file.getOriginalFilename(), content);
        }
    }

    @Operation(summary = "Demande au modèle local où ranger des fichiers")
    @PostMapping
    @ResponseStatus(HttpStatus.ACCEPTED)
    void start(@Valid @RequestBody SortingRequest body) {
        sorting.start(body.subject() == null ? "" : body.subject().strip(), body.files());
    }

    @Operation(summary = "Propositions de rangement")
    @GetMapping
    Sorting state() {
        return sorting.state();
    }

    @Operation(summary = "Arrête le modèle")
    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stop() {
        sorting.stop();
    }
}
