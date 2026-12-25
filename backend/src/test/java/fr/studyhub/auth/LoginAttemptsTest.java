package fr.studyhub.auth;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import fr.studyhub.shared.TooManyAttemptsException;

import org.junit.jupiter.api.Test;

class LoginAttemptsTest {

    private final MovableClock clock = new MovableClock();
    private final LoginAttempts attempts = new LoginAttempts(clock);

    @Test
    void bloqueApresCinqEchecsPuisLibereApresUneMinute() {
        fail(5);
        assertThatThrownBy(attempts::requireAllowed).isInstanceOf(TooManyAttemptsException.class);
        clock.now = clock.now.plus(Duration.ofSeconds(61));
        assertThatCode(attempts::requireAllowed).doesNotThrowAnyException();
    }

    @Test
    void uneReussiteRemetLeCompteurAZero() {
        fail(4);
        attempts.succeeded();
        fail(4);
        assertThatCode(attempts::requireAllowed).doesNotThrowAnyException();
    }

    private void fail(int times) {
        for (int i = 0; i < times; i++) {
            attempts.failed();
        }
    }

    private static class MovableClock extends Clock {
        private Instant now = Instant.parse("2027-01-04T08:00:00Z");

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }
    }
}
