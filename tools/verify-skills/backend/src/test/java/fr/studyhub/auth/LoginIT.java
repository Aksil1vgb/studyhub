package fr.studyhub.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse.BodyHandlers;
import java.util.UUID;

import fr.studyhub.PostgresConfig;
import fr.studyhub.shared.SseEvents;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Flux;

/** Vrai serveur HTTP, vrais cookies : ce que MockMvc ne montre pas. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "server.servlet.session.cookie.secure=false")
@Import({PostgresConfig.class, LoginIT.StreamController.class})
class LoginIT {

    @RestController
    static class StreamController {
        @PostMapping(path = "/api/test-stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
        Flux<ServerSentEvent<Object>> stream() {
            return SseEvents.answer(java.util.List.of(), Flux.just("ligne\nsuivante", "é"));
        }

        @PostMapping(path = "/api/test-failure", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
        Flux<ServerSentEvent<Object>> failure() {
            return SseEvents.answer(java.util.List.of(), Flux.error(new IllegalStateException("détail interne")));
        }
    }

    @LocalServerPort
    int port;
    @Autowired
    JdbcClient jdbc;
    @Autowired
    PasswordEncoder encoder;

    final CookieManager cookies = new CookieManager();
    final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    @Test
    void parcours_connexion_csrf_flux_et_deconnexion() throws Exception {
        jdbc.sql("INSERT INTO app_user (id, email, password_hash) VALUES (?, 'a@test.invalid', ?)")
                .params(UUID.randomUUID(), encoder.encode("secret")).update();

        assertThat(get("/api/subjects")).isEqualTo(401);
        assertThat(post("/api/auth/login", "username=a@test.invalid&password=faux").statusCode()).isEqualTo(401);
        assertThat(post("/api/auth/login", "username=a@test.invalid&password=secret").statusCode()).isEqualTo(204);
        assertThat(get("/api/subjects")).isEqualTo(200);

        var stream = post("/api/test-stream", "");
        assertThat(stream.statusCode()).isEqualTo(200);
        assertThat(stream.body()).contains("event:sources", "{\"text\":\"ligne\\nsuivante\"}", "event:done");
        assertThat(post("/api/test-failure", "").body())
                .contains("event:error", "AI_UNAVAILABLE").doesNotContain("détail interne", "event:done");

        assertThat(post("/api/auth/logout", "").statusCode()).isEqualTo(204);
        assertThat(get("/api/subjects")).isEqualTo(401);
    }

    private int get(String path) throws Exception {
        return http.send(HttpRequest.newBuilder(uri(path)).build(), BodyHandlers.discarding()).statusCode();
    }

    private java.net.http.HttpResponse<String> post(String path, String form) throws Exception {
        var token = cookies.getCookieStore().getCookies().stream()
                .filter(cookie -> cookie.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
        return http.send(HttpRequest.newBuilder(uri(path))
                .header("X-XSRF-TOKEN", token)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form)).build(), BodyHandlers.ofString());
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }
}
