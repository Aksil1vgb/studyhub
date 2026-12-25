package fr.studyhub.activity;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Temps d'étude")
@RestController
@RequestMapping("/api/activity")
class ActivityController {

    /** L'interface envoie le temps par petits morceaux : une durée plus longue serait une erreur de mesure. */
    record StudyRequest(@NotNull UUID courseId, @NotNull LocalDate day, @Min(1) @Max(120) int seconds) {
    }

    private final ActivityService activity;

    ActivityController(ActivityService activity) {
        this.activity = activity;
    }

    @Operation(summary = "Ajoute du temps passé sur un cours")
    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void add(@Valid @RequestBody StudyRequest body) {
        activity.add(body.courseId(), body.day(), body.seconds());
    }

    @Operation(summary = "Temps d'étude par jour et par cours")
    @GetMapping
    List<StudyTime> since(@RequestParam LocalDate since) {
        return activity.since(since);
    }
}
