package fr.studyhub.course;

import java.net.URI;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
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

@Tag(name = "Cours")
@RestController
@RequestMapping("/api")
class CourseController {

    record CourseRequest(
            @NotBlank(message = "Donne un titre au cours.")
            @Size(max = 200, message = "200 caractères au maximum.") String title,
            @Size(max = 4000, message = "4 000 caractères au maximum.") String description,
            UUID chapterId) {
    }

    record GroupRequest(UUID chapterId, @NotNull List<@NotNull UUID> courseIds) {
    }

    record ArrangementRequest(@NotNull List<@Valid @NotNull GroupRequest> groups) {
    }

    private final CourseService courses;

    CourseController(CourseService courses) {
        this.courses = courses;
    }

    @Operation(summary = "Cours des matières non archivées")
    @GetMapping("/courses")
    List<CourseView> list() {
        return courses.listActive();
    }

    @Operation(summary = "Un cours")
    @GetMapping("/courses/{id}")
    CourseView get(@PathVariable UUID id) {
        return courses.get(id);
    }

    @Operation(summary = "Chapitres et cours d'une matière")
    @GetMapping("/subjects/{subjectId}/outline")
    CourseService.Outline outline(@PathVariable UUID subjectId) {
        return courses.outline(subjectId);
    }

    @Operation(summary = "Crée un cours")
    @PostMapping("/subjects/{subjectId}/courses")
    ResponseEntity<CourseView> create(@PathVariable UUID subjectId, @Valid @RequestBody CourseRequest body) {
        CourseView created = courses.create(subjectId, body.chapterId(), body.title(), body.description());
        return ResponseEntity.created(URI.create("/api/courses/" + created.id())).body(created);
    }

    @Operation(summary = "Enregistre l'ordre des cours et leur chapitre")
    @PutMapping("/subjects/{subjectId}/courses/arrangement")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void arrange(@PathVariable UUID subjectId, @Valid @RequestBody ArrangementRequest body) {
        courses.arrange(subjectId, body.groups().stream()
                .map(group -> new CourseService.Group(group.chapterId(), group.courseIds())).toList());
    }

    @Operation(summary = "Modifie un cours")
    @PutMapping("/courses/{id}")
    CourseView update(@PathVariable UUID id, @Valid @RequestBody CourseRequest body) {
        return courses.update(id, body.chapterId(), body.title(), body.description());
    }

    @Operation(summary = "Supprime un cours et son contenu")
    @DeleteMapping("/courses/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        courses.delete(id);
    }
}
