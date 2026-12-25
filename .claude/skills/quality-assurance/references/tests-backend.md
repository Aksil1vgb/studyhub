# Tests backend de référence

Ces tests sont exécutés par `tools/verify-skills`. Ils demandent Docker.

## Base réelle partagée

```java
// fichier: backend/src/test/java/fr/studyhub/PostgresConfig.java
package fr.studyhub;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@TestConfiguration(proxyBeanMethods = false)
public class PostgresConfig {

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgres() {
        return new PostgreSQLContainer(
                DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));
    }
}
```

Les tests qui partagent la même configuration partagent le contexte Spring et le conteneur. Chaque test crée ses propres utilisateurs : aucun nettoyage global n'est nécessaire.

## Modules

```java
// fichier: backend/src/test/java/fr/studyhub/ModularityTest.java
package fr.studyhub;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ModularityTest {

    @Test
    void les_modules_respectent_leurs_frontieres() {
        ApplicationModules.of(StudyHubApplication.class).verify();
    }
}
```

`verify()` échoue sur un cycle ou sur l'usage d'un sous-package interne d'un autre module.

## API et propriété

```java
// fichier: backend/src/test/java/fr/studyhub/subject/SubjectApiIT.java
package fr.studyhub.subject;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import fr.studyhub.PostgresConfig;
import fr.studyhub.auth.StudyHubUser;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresConfig.class)
class SubjectApiIT {

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcClient jdbc;

    @Test
    void le_proprietaire_retrouve_sa_matiere_mais_pas_un_autre_utilisateur() throws Exception {
        var alice = newUser();
        var bob = newUser();
        var location = mvc.perform(post("/api/subjects").with(user(alice)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"Droit civil\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getHeader("Location");

        mvc.perform(get(location).with(user(alice)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Droit civil"));
        mvc.perform(get(location).with(user(bob)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));
        mvc.perform(get("/api/subjects").with(user(bob)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));
    }

    @Test
    void un_nom_vide_est_refuse_avec_un_code_stable() throws Exception {
        mvc.perform(post("/api/subjects").with(user(newUser())).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"  \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fields.name").exists());
    }

    @Test
    void anonyme_et_jeton_csrf_absent_sont_refuses() throws Exception {
        mvc.perform(get("/api/subjects")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/subjects").with(user(newUser()))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"X\"}"))
                .andExpect(status().isForbidden());
    }

    private StudyHubUser newUser() {
        var user = new StudyHubUser(UUID.randomUUID(), UUID.randomUUID() + "@test.invalid", "{noop}x");
        jdbc.sql("INSERT INTO app_user (id, email, password_hash) VALUES (?, ?, ?)")
                .params(user.id(), user.email(), user.passwordHash()).update();
        return user;
    }
}
```

## Passerelle IA

Le test démarre deux serveurs simulés. Le point essentiel est le second : prouver que **rien** n'est parti vers le cloud.

```java
// fichier: backend/src/test/java/fr/studyhub/ai/ModelGatewayIT.java
package fr.studyhub.ai;

import static com.github.tomakehurst.wiremock.client.WireMock.anyRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.matchingJsonPath;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.serverError;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathMatching;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Set;
import java.util.UUID;

import com.github.tomakehurst.wiremock.WireMockServer;
import fr.studyhub.PostgresConfig;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(properties = {
        "studyhub.ai.cloud.enabled=true",
        "studyhub.ai.cloud.api-key=test",
        "studyhub.ai.tasks.DEEP_REASONING.cloud.model=modele-cloud",
        "studyhub.ai.tasks.DEEP_REASONING.cloud.max-output-tokens=500"})
@Import(PostgresConfig.class)
class ModelGatewayIT {

    record Answer(String text) {}

    static final WireMockServer OLLAMA = new WireMockServer(options().dynamicPort());
    static final WireMockServer CLOUD = new WireMockServer(options().dynamicPort());

    @DynamicPropertySource
    static void urls(DynamicPropertyRegistry registry) {
        OLLAMA.start();
        CLOUD.start();
        registry.add("spring.ai.ollama.base-url", OLLAMA::baseUrl);
        registry.add("studyhub.ai.cloud.base-url", CLOUD::baseUrl);
    }

    @AfterAll
    static void stop() {
        OLLAMA.stop();
        CLOUD.stop();
    }

    @Autowired
    ModelGateway gateway;
    @Autowired
    JdbcClient jdbc;

    @BeforeEach
    void stubs() {
        OLLAMA.resetAll();
        CLOUD.resetAll();
        OLLAMA.stubFor(post(urlEqualTo("/api/chat")).willReturn(okJson("""
                {"model": "qwen3:8b", "created_at": "2026-01-01T00:00:00Z", "done": true, "done_reason": "stop",
                 "message": {"role": "assistant", "content": "{\\"text\\": \\"local\\"}"}}
                """)));
        CLOUD.stubFor(post(urlPathMatching(".*/chat/completions")).willReturn(okJson("""
                {"id": "1", "object": "chat.completion", "created": 1, "model": "modele-cloud",
                 "choices": [{"index": 0, "finish_reason": "stop",
                              "message": {"role": "assistant", "content": "{\\"text\\": \\"cloud\\"}"}}]}
                """)));
    }

    @Test
    void la_requete_locale_fixe_le_modele_le_contexte_et_le_schema() {
        var answer = gateway.generate(request(UUID.randomUUID(), AiTask.EXPLAIN, AiMode.LOCAL,
                DataScope.courses(Set.of(UUID.randomUUID()))), Answer.class);

        assertThat(answer.value().text()).isEqualTo("local");
        assertThat(answer.cloud()).isFalse();
        assertThat(answer.model()).isEqualTo("qwen3:8b");
        OLLAMA.verify(postRequestedFor(urlEqualTo("/api/chat"))
                .withRequestBody(matchingJsonPath("$.model", equalTo("qwen3:8b")))
                .withRequestBody(matchingJsonPath("$.options.num_ctx", equalTo("8192")))
                .withRequestBody(matchingJsonPath("$.think", equalTo("false")))
                .withRequestBody(matchingJsonPath("$.format.properties.text")));
        nothingSentToCloud();
    }

    @Test
    void un_seul_cours_non_autorise_bloque_l_envoi() {
        var owner = newUser();
        var allowed = newCourse(owner, true);
        var refused = newCourse(owner, false);

        assertThatThrownBy(() -> gateway.generate(request(owner, AiTask.DEEP_REASONING, AiMode.CLOUD,
                DataScope.courses(Set.of(allowed, refused))), Answer.class))
                .isInstanceOfSatisfying(CloudNotAllowedException.class,
                        error -> assertThat(error.blockedCourses()).containsExactly(refused));
        nothingSentToCloud();
    }

    @Test
    void un_cours_autorise_part_vers_le_cloud() {
        var owner = newUser();
        var scope = DataScope.courses(Set.of(newCourse(owner, true)));

        assertThat(gateway.generate(request(owner, AiTask.DEEP_REASONING, AiMode.CLOUD, scope), Answer.class).value().text())
                .isEqualTo("cloud");
        assertThat(gateway.generate(request(owner, AiTask.DEEP_REASONING, AiMode.AUTOMATIC, scope), Answer.class).value().text())
                .isEqualTo("cloud");
        assertThat(gateway.generate(request(owner, AiTask.DEEP_REASONING, AiMode.LOCAL, scope), Answer.class).value().text())
                .isEqualTo("local");
    }

    @Test
    void automatique_reste_local_sans_autorisation() {
        var owner = newUser();
        var scope = DataScope.courses(Set.of(newCourse(owner, false)));

        assertThat(gateway.generate(request(owner, AiTask.DEEP_REASONING, AiMode.AUTOMATIC, scope), Answer.class).value().text())
                .isEqualTo("local");
        nothingSentToCloud();
    }

    @Test
    void ollama_en_panne_ne_bascule_pas_vers_le_cloud() {
        OLLAMA.stubFor(post(urlEqualTo("/api/chat")).willReturn(serverError()));
        var owner = newUser();
        var scope = DataScope.courses(Set.of(newCourse(owner, true)));

        assertThatThrownBy(() -> gateway.generate(request(owner, AiTask.EXPLAIN, AiMode.AUTOMATIC, scope), Answer.class))
                .isInstanceOf(AiUnavailableException.class);
        nothingSentToCloud();
    }

    @Test
    void un_json_coupe_n_est_pas_une_panne_du_modele() {
        OLLAMA.stubFor(post(urlEqualTo("/api/chat")).willReturn(okJson("""
                {"model": "qwen3:8b", "created_at": "2026-01-01T00:00:00Z", "done": true, "done_reason": "length",
                 "message": {"role": "assistant", "content": "{\\"text\\": \\"loc"}}
                """)));

        assertThatThrownBy(() -> gateway.generate(request(UUID.randomUUID(), AiTask.EXPLAIN, AiMode.LOCAL,
                DataScope.userTextOnly()), Answer.class)).isInstanceOf(InvalidAiOutputException.class);
    }

    @Test
    void les_accolades_d_un_cours_sont_transmises_telles_quelles() {
        gateway.generate(new AiRequest(UUID.randomUUID(), AiTask.EXPLAIN, AiMode.LOCAL, DataScope.userTextOnly(),
                "système", "int main() { return x{0}; } \\frac{a}{b}"), Answer.class);

        OLLAMA.verify(postRequestedFor(urlEqualTo("/api/chat")).withRequestBody(matchingJsonPath(
                "$.messages[?(@.role == 'user' && @.content =~ /.*return x\\{0\\}; \\} .frac\\{a\\}\\{b\\}.*/s)]")));
    }

    private static AiRequest request(UUID owner, AiTask task, AiMode mode, DataScope scope) {
        return new AiRequest(owner, task, mode, scope, "système", "question");
    }

    private static void nothingSentToCloud() {
        CLOUD.verify(0, anyRequestedFor(anyUrl()));
    }

    private UUID newUser() {
        var id = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user (id, email, password_hash) VALUES (?, ?, 'x')").params(id, id + "@test.invalid").update();
        return id;
    }

    private UUID newCourse(UUID owner, boolean cloudAllowed) {
        var subject = UUID.randomUUID();
        var course = UUID.randomUUID();
        jdbc.sql("INSERT INTO subject (id, owner_id, name, created_at, version) VALUES (?, ?, 'S', now(), 0)")
                .params(subject, owner).update();
        jdbc.sql("INSERT INTO course (id, owner_id, subject_id, title) VALUES (?, ?, ?, 'C')")
                .params(course, owner, subject).update();
        if (cloudAllowed) {
            jdbc.sql("INSERT INTO cloud_consent (course_id, owner_id) VALUES (?, ?)").params(course, owner).update();
        }
        return course;
    }
}
```

Pour la recherche, remplace `EmbeddingModel` par une version déterministe avec `@MockitoBean` ou un bean `@Primary` de test : la base est réelle, seuls les vecteurs sont choisis.
