package fr.studyhub;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.matchingJsonPath;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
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

/** Visuels : configurations vérifiées, propositions d'un modèle, avec un faux Ollama. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.files.directory=target/test-visuels"})
@AutoConfigureMockMvc
@Testcontainers
class VisualTest {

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

    private static final String LESSON = """
            # 1 Ordonnancement
            Le tourniquet donne un quantum de temps à chaque processus prêt.
            Un processus prêt devient élu puis bloqué.
            """;
    private static final String CITATION = "Le tourniquet donne un quantum de temps à chaque processus prêt.";
    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;

    private MockHttpSession session;
    private String subject;
    private String course;

    @BeforeEach
    void preparer() throws Exception {
        jdbc.update("delete from app_user");
        session = new MockHttpSession();
        send(post("/api/auth/setup"), "{\"username\":\"etudiant\",\"password\":\"mot-de-passe-solide\"}")
                .andExpect(status().isCreated());
        subject = id(send(post("/api/subjects"),
                "{\"name\":\"Informatique\",\"description\":\"\",\"color\":\"bleu\",\"icon\":\"livre\"}"));
        course = course("Systèmes");
        ollama.resetAll();
        ollama.stubFor(WireMock.get("/api/ps").willReturn(okJson("{\"models\":[]}")));
        ollama.stubFor(WireMock.get("/api/tags").willReturn(okJson(
                "{\"models\":[{\"name\":\"qwen3:8b\",\"size\":5200,\"digest\":\"a\",\"details\":{}}]}")));
        ollama.stubFor(WireMock.post("/api/show").willReturn(okJson("{\"capabilities\":[\"completion\",\"thinking\"]}")));
    }

    // --- Créés à la main

    @Test
    void gardeUneConfigurationCoherente() throws Exception {
        String id = id(add("Mots qui finissent par ab", """
                {"kind":"AUTOMATON","states":["q0"," q1 ","q2"],"initial":["q0"],"accepting":["q2"],
                 "transitions":[{"from":"q0","symbol":"a, b","to":"q0"},{"from":"q0","symbol":"a","to":"q1"},
                                {"from":"q1","symbol":"b","to":"q2"},{"from":"q2","symbol":"epsilon","to":"q0"}]}"""));
        list().andExpect(jsonPath("$.visuals[0].config.kind").value("AUTOMATON")).andExpect(jsonPath("$.visuals[0].origin").value("USER"))
                .andExpect(jsonPath("$.visuals[0].config.states[1]").value("q1"))
                // « a, b » vaut deux transitions, dont une était déjà donnée avec une autre arrivée.
                .andExpect(jsonPath("$.visuals[0].config.transitions.length()").value(5))
                .andExpect(jsonPath("$.visuals[0].config.transitions[4].symbol").value(""));
        send(put("/api/visuals/" + id), request("Vidéo", "{\"kind\":\"VIDEO\",\"url\":\"https://example.org/v\"}"))
                .andExpect(jsonPath("$.edited").value(true)).andExpect(jsonPath("$.config.url").value("https://example.org/v"));
        send(put("/api/visuals/" + id + "/discarded"), "{\"discarded\":true}").andExpect(status().isNoContent());
        send(get("/api/visuals/" + id), "").andExpect(jsonPath("$.discarded").value(true));
        send(delete("/api/visuals/" + id), "").andExpect(status().isNoContent());
        send(get("/api/visuals/" + id), "").andExpect(status().isNotFound());
    }

    @Test
    void gardeLesTroisDernieresSortes() throws Exception {
        add("Glushkov", "{\"kind\":\"REGEX\",\"expression\":\" (a | b)*ab \"}").andExpect(status().isCreated())
                .andExpect(jsonPath("$.config.expression").value("(a|b)*ab"));
        add("Segments", "{\"kind\":\"SEGMENTATION\",\"segments\":[{\"name\":\"Code\",\"base\":1400,\"limit\":1000}]}")
                .andExpect(status().isCreated()).andExpect(jsonPath("$.config.segments[0].limit").value(1000));
        add("Triangle", """
                {"kind":"GEOMETRY","points":[{"name":"A","x":0,"y":0},{"name":"B","x":3,"y":0},{"name":"C","x":0,"y":4.5}],
                 "figures":[{"shape":"POLYGON","points":["A","B","C"]},{"shape":"CIRCLE","points":["A","B"]}]}""")
                .andExpect(status().isCreated()).andExpect(jsonPath("$.config.points[2].y").value(4.5))
                .andExpect(jsonPath("$.config.figures[1].shape").value("CIRCLE"));
    }

    @Test
    void refuseUneConfigurationIncoherente() throws Exception {
        Map<String, String> wrong = Map.ofEntries(
                Map.entry("{\"kind\":\"AUTOMATON\",\"states\":[\"q0\"],\"initial\":[\"q9\"],\"accepting\":[],\"transitions\":[]}", "q9"),
                Map.entry("{\"kind\":\"AUTOMATON\",\"states\":[\"q0\"],\"initial\":[\"q0\"],\"accepting\":[],\"transitions\":[{\"from\":\"q0\",\"symbol\":\"ab\",\"to\":\"q0\"}]}", "une seule lettre"),
                Map.entry("{\"kind\":\"GRAPH\",\"nodes\":[\"A\",\"B\"],\"directed\":false,\"edges\":[{\"from\":\"A\",\"to\":\"B\"},{\"from\":\"B\",\"to\":\"A\"}]}", "deux fois"),
                Map.entry("{\"kind\":\"GRAPH\",\"nodes\":[\"A\",\"B\"],\"directed\":true,\"edges\":[{\"from\":\"A\",\"to\":\"B\",\"weight\":1},{\"from\":\"B\",\"to\":\"A\"}]}", "un poids"),
                Map.entry("{\"kind\":\"SCHEDULING\",\"processes\":[{\"name\":\"P1\",\"arrival\":0,\"duration\":0}],\"quantum\":2}", "durée"),
                Map.entry("{\"kind\":\"PAGING\",\"references\":[1],\"frames\":0}", "cadres"),
                Map.entry("{\"kind\":\"FUNCTION\",\"expressions\":[\"alert(x)\"],\"parameters\":[],\"from\":0,\"to\":1}", "Une fonction"),
                Map.entry("{\"kind\":\"FUNCTION\",\"expressions\":[\"(x\"],\"parameters\":[],\"from\":0,\"to\":1}", "Une fonction"),
                Map.entry("{\"kind\":\"GRAMMAR\",\"start\":\"S\",\"rules\":[{\"left\":\"S\",\"right\":\"aTb\"}]}", "Chaque variable"),
                Map.entry("{\"kind\":\"REGEX\",\"expression\":\"(a|b\"}", "Une expression"),
                Map.entry("{\"kind\":\"REGEX\",\"expression\":\"abcdefghijkl\"}", "11 lettres"),
                Map.entry("{\"kind\":\"SEGMENTATION\",\"segments\":[{\"name\":\"Code\",\"base\":0,\"limit\":0}]}", "une limite"),
                Map.entry("{\"kind\":\"GEOMETRY\",\"points\":[{\"name\":\"A\",\"x\":0,\"y\":0}],\"figures\":[{\"shape\":\"CIRCLE\",\"points\":[\"A\",\"B\"]}]}", "« B »"),
                Map.entry("{\"kind\":\"GEOMETRY\",\"points\":[{\"name\":\"A\",\"x\":0,\"y\":0},{\"name\":\"B\",\"x\":1,\"y\":0}],\"figures\":[{\"shape\":\"POLYGON\",\"points\":[\"A\",\"B\"]}]}", "polygone"),
                Map.entry("{\"kind\":\"DIAGRAM\",\"nodes\":[\"a\",\"a\"],\"links\":[{\"from\":\"a\",\"label\":\"\",\"to\":\"a\"}]}", "identiques"),
                Map.entry("{\"kind\":\"VIDEO\",\"url\":\"javascript:alert(1)\"}", "https"));
        for (var entry : wrong.entrySet()) {
            add("Faux", entry.getKey()).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.detail").value(org.hamcrest.Matchers.containsString(entry.getValue())));
        }
        add("Inconnu", "{\"kind\":\"SCRIPT\"}").andExpect(status().isBadRequest());
        list().andExpect(jsonPath("$.visuals.length()").value(0));
    }

    // --- Proposés par un modèle

    @Test
    void gardeSeulementLesPropositionsUtilisables() throws Exception {
        String lesson = validated("Cours", "COURS", LESSON);
        reply("visuels", "$.model", ".*", Map.of("visuels", List.of(proposed("ORDONNANCEMENT", "Tourniquet", CITATION),
                proposed("SCHEMA", "États", CITATION), proposed("PAGINATION", "Incohérent", CITATION),
                proposed("SCHEMA", "Inventé", "Tout processus finit un jour."), proposed("SCHEMA", "tourniquet !", CITATION),
                proposed("AUTOMATE", "Déterminisation", CITATION))));
        // Déjà déterministe : ne montre pas ce que le titre annonce.
        reply("states", "$.model", ".*", Map.of("states", List.of("q0"), "initial", List.of("q0"), "accepting", List.of("q0"),
                "transitions", List.of(Map.of("from", "q0", "symbol", "a", "to", "q0"))));
        reply("processes", "$.model", ".*", Map.of("processes", List.of(Map.of("name", "P1", "arrival", 0, "duration", 5)), "quantum", 2));
        reply("references", "$.model", ".*", Map.of("references", List.of(1, 2), "frames", 0));
        reply("nodes", "$.model", ".*", Map.of("nodes", List.of("prêt", "élu", "bloqué", "zombie"), "links", List.of(
                Map.of("from", "prêt", "label", "devient", "to", "élu"), Map.of("from", "élu", "label", "devient", "to", "bloqué"),
                Map.of("from", "bloqué", "label", "devient", "to", "zombie"))));
        write(lesson);
        list().andExpect(jsonPath("$.writing.found").value(2)).andExpect(jsonPath("$.writing.skipped").value(0))
                .andExpect(jsonPath("$.visuals[0].config.kind").value("SCHEDULING")).andExpect(jsonPath("$.visuals[0].origin").value("AI"))
                .andExpect(jsonPath("$.visuals[0].source.excerpt").value(CITATION))
                // Une notion absente du cours est retirée du schéma.
                .andExpect(jsonPath("$.visuals[1].config.nodes.length()").value(3)).andExpect(jsonPath("$.visuals[1].config.links.length()").value(2));
        write(lesson);
        list().andExpect(jsonPath("$.visuals.length()").value(2));
        ollama.verify(postRequestedFor(urlEqualTo("/api/chat")).withRequestBody(matchingJsonPath("$.messages[1].content",
                WireMock.containing("à ne pas reprendre :\n- Tourniquet"))));
    }

    // --- Aides de test

    private static Map<String, Object> proposed(String kind, String title, String citation) {
        return Map.of("page", 1, "citation", citation, "sorte", kind, "titre", title, "observer", "Change le quantum.");
    }

    private static String request(String title, String config) {
        return "{\"title\":\"%s\",\"note\":\"\",\"config\":%s}".formatted(title, config);
    }

    private ResultActions add(String title, String config) throws Exception {
        return send(post("/api/courses/" + course + "/visuals"), request(title, config));
    }

    private ResultActions list() throws Exception {
        return send(get("/api/courses/" + course + "/visuals"), "").andExpect(status().isOk());
    }

    private String course(String title) throws Exception {
        return id(send(post("/api/subjects/" + subject + "/courses"),
                "{\"title\":\"%s\",\"description\":\"\"}".formatted(title)));
    }

    private String validated(String title, String role, String text) throws Exception {
        String id = id(mvc.perform(multipart("/api/courses/" + course + "/documents")
                .file(new MockMultipartFile("file", title + ".pdf", "application/pdf", TestPdf.of(text)))
                .param("role", role).session(session).with(csrf())));
        String url = "/api/documents/" + id + "/analysis";
        Awaitility.await().atMost(Duration.ofSeconds(30)).untilAsserted(() -> send(get(url), "")
                .andExpect(jsonPath("$.analysis.state").value("TO_REVIEW")));
        send(post(url + "/validate"), "").andExpect(status().isNoContent());
        return id;
    }

    private ResultActions startWriting(String document) throws Exception {
        return send(post("/api/courses/" + course + "/visuals/writing"), "{\"documentIds\":[\"%s\"]}".formatted(document));
    }

    private void write(String document) throws Exception {
        startWriting(document).andExpect(status().isAccepted());
        Awaitility.await().atMost(Duration.ofSeconds(20)).untilAsserted(() ->
                list().andExpect(jsonPath("$.writing.running").value(false)));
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
