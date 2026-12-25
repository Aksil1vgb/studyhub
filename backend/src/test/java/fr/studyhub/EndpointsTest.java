package fr.studyhub;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Règles valables pour toutes les adresses de l'API, y compris celles qui seront ajoutées plus tard. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.files.directory=target/test-adresses"})
@AutoConfigureMockMvc
@Testcontainers
class EndpointsTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    /** Les seules adresses ouvertes sans connexion. */
    private static final Set<String> OPEN = Set.of("GET /api/auth/status", "POST /api/auth/setup", "POST /api/auth/login");

    private record Endpoint(HttpMethod method, String path) {

        /** Avec un identifiant bien formé mais inconnu. */
        String url() {
            return path.replaceAll("\\{number}", "1").replaceAll("\\{\\w+}", "00000000-0000-4000-8000-000000000000");
        }

        @Override
        public String toString() {
            return method + " " + path;
        }
    }

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    private RequestMappingHandlerMapping mappings;

    @BeforeEach
    void vider() {
        jdbc.update("delete from app_user");
    }

    private List<Endpoint> endpoints() {
        List<Endpoint> all = mappings.getHandlerMethods().entrySet().stream()
                .filter(entry -> entry.getValue().getBeanType().getName().startsWith("fr.studyhub"))
                .flatMap(entry -> entry.getKey().getMethodsCondition().getMethods().stream().flatMap(method ->
                        entry.getKey().getPatternValues().stream().map(path -> new Endpoint(method.asHttpMethod(), path))))
                .toList();
        assertThat(all).hasSizeGreaterThan(100);
        return all;
    }

    @Test
    void demandentToutesUneConnexion() throws Exception {
        for (Endpoint endpoint : endpoints()) {
            int status = mvc.perform(request(endpoint.method(), endpoint.url()).with(csrf())
                    .contentType(MediaType.APPLICATION_JSON).content("{}")).andReturn().getResponse().getStatus();
            if (OPEN.contains(endpoint.toString())) {
                assertThat(status).as(endpoint.toString()).isNotEqualTo(401);
            } else {
                assertThat(status).as(endpoint.toString()).isEqualTo(401);
            }
        }
    }

    @Test
    void refusentToutesUneEcritureSansJeton() throws Exception {
        MockHttpSession session = connected();
        for (Endpoint endpoint : endpoints()) {
            if (endpoint.method() != HttpMethod.GET) {
                assertThat(mvc.perform(request(endpoint.method(), endpoint.url()).session(session)
                        .contentType(MediaType.APPLICATION_JSON).content("{}")).andReturn().getResponse().getStatus())
                        .as(endpoint.toString()).isEqualTo(403);
            }
        }
    }

    /** Un contenu absent ou à quelqu'un d'autre se lit de la même façon, et une demande vide n'est jamais une erreur interne. */
    @Test
    void neTombentJamaisEnErreurInterne() throws Exception {
        MockHttpSession session = connected();
        for (Endpoint endpoint : endpoints()) {
            // Ces deux-là attendent un fichier, ou répondent plus tard.
            if (endpoint.path().equals("/api/backup/restore") || endpoint.path().endsWith("/answer") && endpoint.method() == HttpMethod.POST) {
                continue;
            }
            int status = mvc.perform(request(endpoint.method(), endpoint.url()).session(session).with(csrf())
                    .contentType(MediaType.APPLICATION_JSON).content("{}")).andReturn().getResponse().getStatus();
            assertThat(status).as(endpoint.toString()).isNotEqualTo(500);
            if (endpoint.method() == HttpMethod.GET && endpoint.path().contains("{")) {
                assertThat(status).as(endpoint.toString()).isIn(400, 404);
            }
        }
    }

    @Test
    void sontToutesDecrites() throws Exception {
        String description = mvc.perform(get("/api/openapi").session(connected())).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        Map<String, Map<String, Map<String, Object>>> paths = JsonPath.read(description, "$.paths");
        Set<String> described = paths.entrySet().stream().flatMap(path -> path.getValue().entrySet().stream()
                .filter(operation -> operation.getValue().get("summary") != null)
                .map(operation -> operation.getKey().toUpperCase() + " " + path.getKey())).collect(Collectors.toCollection(TreeSet::new));
        assertThat(described).containsAll(endpoints().stream().map(Endpoint::toString).toList());
    }

    private MockHttpSession connected() throws Exception {
        MockHttpSession session = new MockHttpSession();
        mvc.perform(post("/api/auth/setup").session(session).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"etudiant\",\"password\":\"mot-de-passe-solide\"}")).andExpect(status().isCreated());
        return session;
    }
}
