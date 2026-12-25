package fr.studyhub.progress;

import java.time.ZoneId;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** {@code zone} : fuseau de la page, qui décide du jour de chaque réponse. */
@Tag(name = "Progression")
@RestController
@RequestMapping("/api")
class ProgressController {

    private final ProgressService progress;

    ProgressController(ProgressService progress) {
        this.progress = progress;
    }

    @Operation(summary = "Statuts, résultats et révisions prévues de tous les cours")
    @GetMapping("/progress")
    ProgressService.Progress all(@RequestParam ZoneId zone) {
        return progress.all(zone);
    }

    @Operation(summary = "Statut, résultats et révisions prévues d'un cours")
    @GetMapping("/courses/{courseId}/progress")
    ProgressService.Progress of(@PathVariable UUID courseId, @RequestParam ZoneId zone) {
        return progress.of(courseId, zone);
    }
}
