package fr.studyhub.notification;

import java.time.Instant;
import java.util.List;

import fr.studyhub.auth.CurrentUser;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Notifications")
@RestController
@RequestMapping("/api/notifications")
class NotificationController {

    /** @param until date de la plus récente affichée */
    record Seen(@NotNull Instant until) {
    }

    private final Notifications notifications;
    private final CurrentUser currentUser;

    NotificationController(Notifications notifications, CurrentUser currentUser) {
        this.notifications = notifications;
        this.currentUser = currentUser;
    }

    @Operation(summary = "Notifications, de la plus récente à la plus ancienne")
    @GetMapping
    List<Notifications.View> list() {
        return notifications.list(currentUser.id());
    }

    @Operation(summary = "Marque comme vues les notifications affichées")
    @PostMapping("/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void read(@Valid @RequestBody Seen seen) {
        notifications.read(currentUser.id(), seen.until());
    }

    @Operation(summary = "Efface les notifications affichées")
    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void clear(@RequestParam Instant until) {
        notifications.clear(currentUser.id(), until);
    }
}
