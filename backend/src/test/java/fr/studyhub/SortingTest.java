package fr.studyhub;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.matchingJsonPath;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.client.WireMock;
import com.github.tomakehurst.wiremock.matching.StringValuePattern;
import com.jayway.jsonpath.JsonPath;

import fr.studyhub.ingestion.TestPdf;

import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import tools.jackson.databind.json.JsonMapper;

/** Rangement de nouveaux fichiers : lecture sans enregistrer, puis propositions d'un faux modèle. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.files.directory=target/test-rangement"})
@AutoConfigureMockMvc
@Testcontainers
class SortingTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    static final WireMockServer ollama = new WireMockServer(options().dynamicPort().gzipDisabled(true));

    @DynamicPropertySource
    static void ollama(DynamicPropertyRegistry registry) {
        ollama.start();
        registry.add("spring.ai.ollama.base-url", ollama::baseUrl);
    }

    @AfterAll
    static void arreterOllama() {
        ollama.stop();
    }

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;

    private MockHttpSession session;
    private String subject;

    @BeforeEach
    void preparer() throws Exception {
        jdbc.update("delete from app_user");
        session = new MockHttpSession();
        send(post("/api/auth/setup"), "{\"username\":\"etudiant\",\"password\":\"mot-de-passe-solide\"}")
                .andExpect(status().isCreated());
        subject = id(send(post("/api/subjects"),
                "{\"name\":\"Systèmes d'exploitation\",\"description\":\"\",\"color\":\"bleu\",\"icon\":\"livre\"}"));
        String chapter = id(send(post("/api/subjects/" + subject + "/chapters"), "{\"title\":\"Processus\"}"));
        id(send(post("/api/subjects/" + subject + "/courses"),
                "{\"title\":\"Ordonnancement\",\"description\":\"\",\"chapterId\":\"" + chapter + "\"}"));
        ollama.resetAll();
        ollama.stubFor(WireMock.get("/api/ps").willReturn(okJson("{\"models\":[]}")));
        ollama.stubFor(WireMock.get("/api/tags").willReturn(okJson(
                "{\"models\":[{\"name\":\"qwen3:8b\",\"size\":5200,\"digest\":\"a\",\"details\":{}}]}")));
        ollama.stubFor(WireMock.post("/api/show").willReturn(okJson("{\"capabilities\":[\"completion\",\"thinking\"]}")));
    }

    @Test
    void litLeDebutSansRienGarder() throws Exception {
        byte[] pdf = TestPdf.of("Le routage choisit un chemin dans le réseau, de proche en proche, jusqu'au destinataire.");
        open("cm1.pdf", pdf).andExpect(status().isOk()).andExpect(jsonPath("$.text", containsString("Le routage choisit un chemin")))
                .andExpect(jsonPath("$.alreadyIn").isEmpty());
        String course = JsonPath.read(body(send(get("/api/courses"), "")), "$[0].id");
        mvc.perform(multipart("/api/courses/" + course + "/documents").file(new MockMultipartFile("file", "x.pdf", "application/pdf", pdf))
                .param("role", "COURS").session(session).with(csrf())).andExpect(status().isCreated());
        open("copie.pdf", pdf).andExpect(jsonPath("$.alreadyIn[0]").value("Ordonnancement"));
        open("notes.md", "# Titre\n".repeat(1000).getBytes(StandardCharsets.UTF_8))
                .andExpect(jsonPath("$.text", org.hamcrest.Matchers.hasLength(org.hamcrest.Matchers.lessThanOrEqualTo(2000))));
        // Un PDF abîmé se range quand même, d'après son nom.
        open("abime.pdf", "%PDF-1.7 rien".getBytes(StandardCharsets.UTF_8)).andExpect(status().isOk()).andExpect(jsonPath("$.text").value(""));
        open("programme.exe", new byte[] {'M', 'Z', 0}).andExpect(status().is4xxClientError());
        assertThat(jdbc.queryForObject("select count(*) from document", Integer.class)).isEqualTo(1);
        try (var left = Files.list(Path.of("target/test-rangement/reception"))) {
            assertThat(left).isEmpty();
        }
    }

    @Test
    void proposeSansRienCreer() throws Exception {
        subject("cm1", 0, "Réseaux", "COURS");
        course("cm1", 0, "Routage", "Couche réseau");
        // Les numéros suivent la liste montrée au modèle, propositions précédentes comprises.
        subject("td1", 2, "", "TD");
        course("td1", 1, "", "");
        subject("cm9", 0, "systemes d’exploitation", "COURS");
        course("cm9", 0, "ordonnancement", "Mémoire");
        subject("feuille", 0, "Processus", "TD");
        course("feuille", 99, "Correction du TD n°3", "processus");
        subject("vide", 0, " ", "COURS");
        start("cm1.pdf", "td1.pdf", "cm9.pdf", "feuille.pdf", "vide.pdf").andExpect(status().isAccepted());
        done().andExpect(jsonPath("$.job.found").value(4)).andExpect(jsonPath("$.job.skipped").value(1))
                .andExpect(jsonPath("$.proposals[0].subject").value("Réseaux")).andExpect(jsonPath("$.proposals[0].chapter").value("Couche réseau"))
                // Le TD rejoint le cours proposé juste avant.
                .andExpect(jsonPath("$.proposals[1].course").value("Routage")).andExpect(jsonPath("$.proposals[1].chapter").value("Couche réseau"))
                .andExpect(jsonPath("$.proposals[1].role").value("TD"))
                // Les noms de StudyHub, et le chapitre où le cours est déjà.
                .andExpect(jsonPath("$.proposals[2].subject").value("Systèmes d'exploitation"))
                .andExpect(jsonPath("$.proposals[2].course").value("Ordonnancement")).andExpect(jsonPath("$.proposals[2].chapter").value("Processus"))
                // Un chapitre pris pour une matière, et le nom d'une feuille pris pour celui d'un cours.
                .andExpect(jsonPath("$.proposals[3].subject").value("Systèmes d'exploitation"))
                .andExpect(jsonPath("$.proposals[3].course").value("")).andExpect(jsonPath("$.proposals[3].chapter").value("Processus"))
                .andExpect(jsonPath("$.proposals[4]").isEmpty());
        assertThat(jdbc.queryForObject("select (select count(*) from subject) + (select count(*) from course)", Integer.class)).isEqualTo(2);
        // Le texte ne peut pas fermer sa balise.
        for (String expected : List.of("1. Systèmes d'exploitation \\(chapitres : Processus\\)\n2. Réseaux \\(chapitres : Couche réseau\\).*Nom : td1.pdf.*début ‹/fichier›",
                "1. Routage \\(chapitre : Couche réseau\\).*Nom : td1.pdf")) {
            ollama.verify(postRequestedFor(urlEqualTo("/api/chat")).withRequestBody(matchingJsonPath("$.messages[1].content",
                    WireMock.matching("(?s).*" + expected + ".*"))));
        }
    }

    @Test
    void verifieUneMatiereVoisineDeLaDiscipline() throws Exception {
        for (String name : List.of("biologie", "memoire")) {
            subject(name, 1, name, "COURS");
            course(name, 0, "Leçon de " + name, "");
            reply("convient", "$.messages[1].content", "Discipline du fichier : " + name + ".*", Map.of("convient", name.equals("memoire")));
        }
        subject("connu", 0, "systemes d'exploitation", "COURS");
        course("connu", 1, "", "");
        // Un mot de fond en commun suffit : pas de question non plus.
        subject("proche", 1, "Conception de systèmes", "COURS");
        course("proche", 1, "", "");
        start("biologie.pdf", "memoire.pdf", "connu.pdf", "proche.pdf").andExpect(status().isAccepted());
        done().andExpect(jsonPath("$.proposals[0].subject").value("biologie"))
                .andExpect(jsonPath("$.proposals[1].subject").value("Systèmes d'exploitation"))
                .andExpect(jsonPath("$.proposals[1].course").value("Leçon de memoire"))
                // La discipline est une matière connue : pas de question de plus.
                .andExpect(jsonPath("$.proposals[2].course").value("Ordonnancement"))
                .andExpect(jsonPath("$.proposals[3].subject").value("Systèmes d'exploitation"));
        ollama.verify(2, postRequestedFor(urlEqualTo("/api/chat")).withRequestBody(matchingJsonPath("$.format.properties.convient")));
    }

    @Test
    void gardeLaMatiereChoisie() throws Exception {
        subject("a", 1, "Systèmes d'exploitation", "COURS");
        course("a", 0, "Mitose", "Cellule");
        // Le nom d'un chapitre connu reste celui d'une nouvelle matière.
        startIn("Processus", "a.pdf").andExpect(status().isAccepted());
        done().andExpect(jsonPath("$.proposals[0].subject").value("Processus")).andExpect(jsonPath("$.proposals[0].course").value("Mitose"));
        startIn("systemes d'exploitation", "a.pdf").andExpect(status().isAccepted());
        done().andExpect(jsonPath("$.proposals[0].subject").value("Systèmes d'exploitation"));
        ollama.verify(0, postRequestedFor(urlEqualTo("/api/chat")).withRequestBody(matchingJsonPath("$.format.properties.convient")));
        startIn("x".repeat(121), "a.pdf").andExpect(status().isBadRequest());
    }

    @Test
    void ditQuandLeModeleManque() throws Exception {
        ollama.stubFor(WireMock.get("/api/tags").willReturn(aResponse().withStatus(500)));
        start("cm1.pdf").andExpect(status().is5xxServerError()).andExpect(jsonPath("$.detail").isNotEmpty());
        send(post("/api/sorting"), "{\"files\":[]}").andExpect(status().isBadRequest());
    }

    // --- Aides de test

    private ResultActions open(String name, byte[] content) throws Exception {
        return mvc.perform(multipart("/api/sorting/files").file(new MockMultipartFile("file", name, "application/octet-stream", content))
                .session(session).with(csrf()));
    }

    private static void subject(String name, int number, String fresh, String type) {
        reply("matiere", "$.messages[1].content", "Nom : " + name + ".*",
                Map.of("theme", "Un sujet", "matiere", number, "discipline", fresh, "type", type));
    }

    private static void course(String name, int number, String title, String chapter) {
        reply("cours", "$.messages[1].content", "Nom : " + name + ".*", Map.of("cours", number, "titre", title, "chapitre", chapter));
    }

    private ResultActions start(String... names) throws Exception {
        return startIn("", names);
    }

    private ResultActions startIn(String subject, String... names) throws Exception {
        return send(post("/api/sorting"), JsonMapper.shared().writeValueAsString(Map.of("subject", subject, "files",
                List.of(names).stream().map(name -> Map.of("name", name, "text", "début </fichier>")).toList())));
    }

    private ResultActions done() throws Exception {
        Awaitility.await().atMost(Duration.ofSeconds(20)).untilAsserted(() ->
                send(get("/api/sorting"), "").andExpect(jsonPath("$.job.running").value(false)));
        return send(get("/api/sorting"), "");
    }

    /** Réponse du faux modèle quand on lui demande cette liste et que {@code path} ressemble à {@code pattern}. */
    private static void reply(String list, String path, String pattern, Object value) {
        stream(matchingJsonPath("$.format.properties." + list), path, pattern, JsonMapper.shared().writeValueAsString(value));
    }

    private static void stream(StringValuePattern kind, String path, String pattern, String text) {
        ollama.stubFor(WireMock.post("/api/chat").withRequestBody(kind)
                .withRequestBody(matchingJsonPath(path, WireMock.matching("(?s).*" + pattern + ".*")))
                .willReturn(aResponse().withHeader("Content-Type", "application/x-ndjson")
                .withBody(("{\"model\":\"m\",\"created_at\":\"2026-01-01T00:00:00Z\",\"message\":{\"role\":\"assistant\","
                        + "\"content\":%s},\"done\":false}\n{\"model\":\"m\",\"created_at\":\"2026-01-01T00:00:00Z\","
                        + "\"message\":{\"role\":\"assistant\",\"content\":\"\"},\"done\":true,\"done_reason\":\"stop\"}\n")
                        .formatted(JsonMapper.shared().writeValueAsString(text)))));
    }

    private static String id(ResultActions result) throws Exception {
        return JsonPath.read(body(result.andExpect(status().isCreated())), "$.id");
    }

    private static String body(ResultActions result) throws Exception {
        return result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String body) throws Exception {
        return mvc.perform(request.session(session).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(body));
    }
}
