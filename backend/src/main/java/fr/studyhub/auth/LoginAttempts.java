package fr.studyhub.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import fr.studyhub.shared.TooManyAttemptsException;

import org.springframework.stereotype.Component;

/**
 * Bloque la connexion une minute après cinq échecs consécutifs.
 * L'application n'a qu'un compte : un compteur unique suffit et ne peut pas grossir sans limite.
 */
@Component
class LoginAttempts {

    static final int MAX_FAILURES = 5;
    static final Duration LOCK = Duration.ofMinutes(1);

    private final Clock clock;
    private int failures;
    private Instant lockedUntil = Instant.MIN;

    LoginAttempts() {
        this(Clock.systemUTC());
    }

    LoginAttempts(Clock clock) {
        this.clock = clock;
    }

    synchronized void requireAllowed() {
        if (clock.instant().isBefore(lockedUntil)) {
            throw new TooManyAttemptsException("Trop d'essais. Attends une minute avant de recommencer.");
        }
    }

    synchronized void failed() {
        if (++failures >= MAX_FAILURES) {
            lockedUntil = clock.instant().plus(LOCK);
            failures = 0;
        }
    }

    synchronized void succeeded() {
        failures = 0;
    }
}
