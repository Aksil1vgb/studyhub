package fr.studyhub;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.matchingJsonPath;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipInputStream;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.client.WireMock;
import com.github.tomakehurst.wiremock.http.Fault;
import com.jayway.jsonpath.JsonPath;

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
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** IA en ligne, avec un faux Ollama et un faux fournisseur : ce qui part, ce qui ne part pas, et ce qui en reste. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.analysis.automatic=false", "studyhub.search.automatic=false",
        "studyhub.files.directory=target/test-en-ligne"})
@AutoConfigureMockMvc
@Testcontainers
class CloudTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    static final WireMockServer ollama = new WireMockServer(options().dynamicPort().gzipDisabled(true));
    static final WireMockServer online = new WireMockServer(options().dynamicPort().gzipDisabled(true));

    @DynamicPropertySource
    static void serveurs(DynamicPropertyRegistry registry) {
        ollama.start();
        online.start();
        registry.add("spring.ai.ollama.base-url", ollama::baseUrl);
    }

    @AfterAll
    static void arreter() {
        ollama.stop();
        online.stop();
    }

    private static final String KEY = "sk-cle-tres-secrete-123";
    private static final String CHAT = "/v1/chat/completions";
    private static final String PROOF = "Démontre que tout arbre a une feuille.";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;

    private MockHttpSession session;
    private String subject;
    private String graphs;
    private String systems;
    private String provider;
    private String model;

    @BeforeEach
    void preparer() throws Exception {
        jdbc.update("delete from app_user");
        session = new MockHttpSession();
        send(post("/api/auth/setup"), "{\"username\":\"etudiant\",\"password\":\"mot-de-passe-solide\"}")
                .andExpect(status().isCreated());
        ollama.resetAll();
        ollama.stubFor(WireMock.get("/api/version").willReturn(okJson("{\"version\":\"0.40.1\"}")));
        ollama.stubFor(WireMock.get("/api/ps").willReturn(okJson("{\"models\":[]}")));
        ollama.stubFor(WireMock.get("/api/tags").willReturn(okJson(
                "{\"models\":[{\"name\":\"qwen3:8b\",\"size\":5200,\"digest\":\"a\",\"details\":{}}]}")));
        ollama.stubFor(WireMock.post("/api/show").willReturn(okJson("{\"capabilities\":[\"completion\",\"thinking\"]}")));
        ollama.stubFor(WireMock.post("/api/chat").willReturn(aResponse().withHeader("Content-Type", "application/x-ndjson")
                .withBody("""
                        {"model":"m","created_at":"2026-01-01T00:00:00Z","message":{"role":"assistant","content":"Réponse locale."},"done":false}
                        {"model":"m","created_at":"2026-01-01T00:00:00Z","message":{"role":"assistant","content":""},"done":true,"done_reason":"stop","prompt_eval_count":20,"eval_count":50,"eval_duration":2000000000}
                        """)));
        online.resetAll();
        respond(part("Réponse "), part("en ligne."), "{\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}",
                "{\"choices\":[],\"usage\":{\"prompt_tokens\":1000,\"completion_tokens\":2000}}");
        subject = create("/api/subjects", "{\"name\":\"Info\",\"description\":\"\",\"color\":\"bleu\",\"icon\":\"livre\"}");
        graphs = course("Graphes");
        systems = course("Systèmes");
        provider = provider("Nuage", "/v1");
        model = model(provider, "grand-modele");
    }

    // --- Fournisseurs et clé

    @Test
    void neRendJamaisLaCleEtNeLaSauvegardePas() throws Exception {
        assertThat(body(send(get("/api/cloud"), "").andExpect(status().isOk())
                .andExpect(jsonPath("$.mode").value("LOCAL"))
                .andExpect(jsonPath("$.providers[0].models[0].name").value("grand-modele")))).doesNotContain(KEY).doesNotContain("Key");
        byte[] stored = jdbc.queryForObject("select api_key from cloud_provider", byte[].class);
        assertThat(new String(stored, StandardCharsets.ISO_8859_1)).doesNotContain("secrete");

        send(put("/api/cloud/providers/" + provider), "{\"name\":\"Nuage 2\",\"apiKey\":\"\"}").andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select api_key from cloud_provider", byte[].class)).isEqualTo(stored);

        send(post("/api/backup"), "").andExpect(status().isOk());
        byte[] backup = send(get("/api/backup/file"), "").andReturn().getResponse().getContentAsByteArray();
        int entries = 0;
        try (var zip = new ZipInputStream(new ByteArrayInputStream(backup))) {
            for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry(), entries++) {
                assertThat(entry.getName()).doesNotContain("cloud_");
            }
        }
        assertThat(entries).isGreaterThan(10);
    }

    @Test
    void refuseUneAdresseNonChiffreeEtUneCleAbimee() throws Exception {
        for (String url : List.of("http://exemple.fr/v1", "ftp://exemple.fr", "https://moi:mdp@exemple.fr/v1", "https://", "exemple.fr")) {
            send(post("/api/cloud/providers"), providerJson("Autre", url, KEY)).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.detail").value(containsString("https://")));
        }
        send(post("/api/cloud/providers"), providerJson("Autre", "https://exemple.fr/v1", "clé avec espace"))
                .andExpect(status().isConflict());
        send(post("/api/cloud/providers"), providerJson("nuage", "https://exemple.fr/v1", KEY)).andExpect(status().isConflict());
        send(put("/api/cloud/settings"), "{\"mode\":\"CLOUD\",\"monthlyLimit\":5}").andExpect(status().isConflict());
    }

    @Test
    void listeLesModelesDuFournisseur() throws Exception {
        online.stubFor(WireMock.get("/v1/models").withHeader("Authorization", equalTo("Bearer " + KEY))
                .willReturn(okJson("{\"data\":[{\"id\":\"models/petit\"},{\"id\":\"grand\"}]}")));
        send(get("/api/cloud/providers/" + provider + "/available-models"), "").andExpect(status().isOk())
                .andExpect(jsonPath("$").value(contains("grand", "petit")));
        online.stubFor(WireMock.get("/v1/models").willReturn(aResponse().withStatus(401)));
        send(get("/api/cloud/providers/" + provider + "/available-models"), "").andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.detail").value(containsString("Nuage n'a pas donné")));
    }

    // --- Autorisations

    @Test
    void enLocalRienNePartMemeSiToutEstAutorise() throws Exception {
        allow(provider, graphs);
        settings("CLOUD", "5");
        String id = start(graphs, PROOF);
        assertThat(answer(id, "LOCAL", false)).contains("Réponse locale.");
        ollama.stubFor(WireMock.post("/api/chat").willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER)));
        assertThat(answer(id, "LOCAL", false)).contains("event:error");
        online.verify(0, WireMock.anyRequestedFor(anyUrl()));
    }

    @Test
    void demandeLAccordPourLeCoursPuisEnvoieEtGardeLaTrace() throws Exception {
        String id = start(graphs, PROOF);
        assertThat(answer(id, "CLOUD", false)).contains("CLOUD_NOT_ALLOWED", "« Graphes »", graphs, provider)
                .doesNotContain("event:done");
        online.verify(0, WireMock.anyRequestedFor(anyUrl()));
        ollama.verify(0, postRequestedFor(urlEqualTo("/api/chat")));
        assertThat(jdbc.queryForObject("select count(*) from ai_call", Integer.class)).isZero();

        allow(provider, graphs);
        assertThat(answer(id, "CLOUD", false)).containsSubsequence("event:route", "Nuage", "Réponse ", "en ligne.", "event:done");
        online.verify(1, postRequestedFor(urlEqualTo(CHAT))
                .withHeader("Authorization", equalTo("Bearer " + KEY))
                .withRequestBody(matchingJsonPath("$.model", equalTo("grand-modele")))
                .withRequestBody(matchingJsonPath("$.max_tokens", equalTo("8000")))
                .withRequestBody(matchingJsonPath("$.messages[0].role", equalTo("system")))
                .withRequestBody(matchingJsonPath("$.messages[1].content", equalTo(PROOF))));
        send(get("/api/conversations/" + id), "")
                .andExpect(jsonPath("$.messages[1].cloud").value(true))
                .andExpect(jsonPath("$.messages[1].provider.name").value("Nuage"))
                .andExpect(jsonPath("$.messages[1].aboutCourse").value(true))
                .andExpect(jsonPath("$.conversation.model").isEmpty());
        // 1 000 jetons à 2 $ et 2 000 à 6 $ le million.
        send(get("/api/cloud/calls"), "").andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].courses").value(contains("Graphes")))
                .andExpect(jsonPath("$[0].cost").value(0.014)).andExpect(jsonPath("$[0].costEstimated").value(false))
                .andExpect(jsonPath("$[0].outcome").value("COMPLETE"));
        send(get("/api/cloud"), "").andExpect(jsonPath("$.spentThisMonth").value(0.014))
                .andExpect(jsonPath("$.providers[0].courseIds").value(contains(graphs)));

        send(delete("/api/cloud/providers/" + provider + "/courses/" + graphs), "").andExpect(status().isNoContent());
        assertThat(answer(id, "CLOUD", false)).contains("CLOUD_NOT_ALLOWED");
        online.verify(1, postRequestedFor(urlEqualTo(CHAT)));
    }

    @Test
    void unAccordNeVautQuePourUnFournisseur() throws Exception {
        allow(provider, graphs);
        String other = provider("Ailleurs", "/autre");
        String otherModel = model(other, "petit-modele");
        String id = start(graphs, PROOF);
        assertThat(answer(id, answerJson("CLOUD", otherModel, false))).contains("CLOUD_NOT_ALLOWED", "Ailleurs");
        online.verify(0, WireMock.anyRequestedFor(anyUrl()));
    }

    @Test
    void refuseSiUnCoursDeLHistoriqueNEstPasAutorise() throws Exception {
        allow(provider, graphs);
        String id = start(systems, "Un secret du cours de systèmes");
        answer(id, "LOCAL", false);
        send(put("/api/conversations/" + id), "{\"title\":\"T\",\"courseId\":\"%s\"}".formatted(graphs)).andExpect(status().isOk());
        send(post("/api/conversations/" + id + "/messages"), "{\"question\":\"Et ici ?\"}").andExpect(status().isCreated());
        assertThat(answer(id, "CLOUD", false)).contains("CLOUD_NOT_ALLOWED", "« Systèmes »").doesNotContain("« Graphes »");
        // Supprimé, il ne peut plus être autorisé, et ce qu'il en reste ne part pas pour autant.
        send(delete("/api/courses/" + systems), "").andExpect(status().isNoContent());
        assertThat(answer(id, "CLOUD", false)).contains("CLOUD_NOT_ALLOWED", "cours supprimé");
        online.verify(0, WireMock.anyRequestedFor(anyUrl()));
    }

    @Test
    void gardeIciLesEchangesPersonnelsSaufDemande() throws Exception {
        String id = start(null, "Je suis stressé par mes examens");
        answer(id, "LOCAL", false);
        send(post("/api/conversations/" + id + "/messages"), "{\"question\":\"Première en ligne\"}").andExpect(status().isCreated());
        assertThat(answer(id, "CLOUD", false)).contains("event:done");
        send(post("/api/conversations/" + id + "/messages"), "{\"question\":\"Deuxième en ligne\"}").andExpect(status().isCreated());
        assertThat(answer(id, "CLOUD", false)).contains("event:done");
        var sent = online.findAll(postRequestedFor(urlEqualTo(CHAT)));
        assertThat(sent.getLast().getBodyAsString()).contains("Première en ligne", "Réponse en ligne.", "Deuxième en ligne");
        assertThat(sent).noneMatch(request -> request.getBodyAsString().contains("stressé"));

        assertThat(answer(id, "CLOUD", true)).contains("event:done");
        assertThat(online.findAll(postRequestedFor(urlEqualTo(CHAT))).getLast().getBodyAsString()).contains("stressé");
    }

    @Test
    void neDonnePasAccesAuxReglagesDUnAutreCompte() throws Exception {
        jdbc.update("insert into app_user (id, username, password_hash, created_at) values (gen_random_uuid(), 'autre', 'x', now())");
        jdbc.execute("alter table cloud_model drop constraint cloud_model_provider_fk");
        try {
            jdbc.update("update cloud_provider set owner_id = (select id from app_user where username = 'autre')");
            jdbc.update("update cloud_model set owner_id = (select id from app_user where username = 'autre')");
            send(get("/api/cloud"), "").andExpect(jsonPath("$.providers.length()").value(0));
            send(get("/api/cloud/providers/" + provider + "/available-models"), "").andExpect(status().isNotFound());
            send(put("/api/cloud/providers/" + provider + "/courses/" + graphs), "").andExpect(status().isNotFound());
            send(delete("/api/cloud/providers/" + provider), "").andExpect(status().isNoContent());
            assertThat(jdbc.queryForObject("select count(*) from cloud_provider", Integer.class)).isEqualTo(1);
            assertThat(answer(start(null, "Question"), "CLOUD", false)).contains("CLOUD_FAILED", "supprimé");
            online.verify(0, WireMock.anyRequestedFor(anyUrl()));
        } finally {
            jdbc.update("delete from cloud_model");
            jdbc.execute("alter table cloud_model add constraint cloud_model_provider_fk foreign key (provider_id, owner_id) "
                    + "references cloud_provider (id, owner_id) on delete cascade");
        }
    }

    // --- Mode automatique

    @Test
    void choisitSelonLaQuestionEtLesAutorisations() throws Exception {
        settings("AUTOMATIC", "5");
        assertThat(route(graphs, "Qu'est-ce qu'un graphe ?")).isEqualTo("ORDINARY");
        assertThat(route(graphs, PROOF)).isEqualTo("NOT_ALLOWED");
        assertThat(route(null, PROOF)).isEqualTo("NO_COURSE");
        online.verify(0, WireMock.anyRequestedFor(anyUrl()));
        allow(provider, graphs);
        assertThat(route(graphs, PROOF)).isEqualTo("DEMANDING");
        online.verify(1, postRequestedFor(urlEqualTo(CHAT)));
        settings("AUTOMATIC", "0.01");
        assertThat(route(graphs, PROOF)).isEqualTo("LIMIT");
        settings("AUTOMATIC", "5");
        online.stubFor(WireMock.post(CHAT).willReturn(aResponse().withStatus(503)));
        assertThat(route(graphs, PROOF)).isEqualTo("CLOUD_FAILED");
        send(delete("/api/cloud/providers/" + provider), "").andExpect(status().isNoContent());
        assertThat(route(graphs, PROOF)).isEqualTo("NO_MODEL");
    }

    // --- Pannes, coût et différences entre fournisseurs

    @Test
    void enLigneUnePanneNeRelancePasLeModeleLocal() throws Exception {
        // Ollama arrêté n'empêche pas une question en ligne.
        ollama.stubFor(WireMock.get("/api/ps").willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER)));
        String id = start(null, "Question");
        assertThat(answer(id, "CLOUD", false)).contains("event:done");
        for (var failure : Map.of(401, "refuse ta clé", 402, "plus de crédit", 404, "ne connaît pas", 429, "trop de demandes",
                500, "en panne", 302, "a refusé").entrySet()) {
            online.stubFor(WireMock.post(CHAT).willReturn(aResponse().withStatus(failure.getKey())
                    .withHeader("Location", online.baseUrl() + "/piege").withBody("détail secret")));
            assertThat(answer(id, "CLOUD", false)).contains("CLOUD_FAILED", failure.getValue()).doesNotContain("détail secret");
        }
        online.verify(0, WireMock.anyRequestedFor(urlEqualTo("/piege")));
        ollama.verify(0, postRequestedFor(urlEqualTo("/api/chat")));
        assertThat(jdbc.queryForObject("select sum(cost) from ai_call where outcome = 'FAILED'", Double.class)).isZero();
    }

    @Test
    void respecteLePlafondDuMois() throws Exception {
        settings("CLOUD", "0.01");
        String id = start(null, "Question");
        assertThat(answer(id, "CLOUD", false)).contains("event:done");
        assertThat(answer(id, "CLOUD", false)).contains("CLOUD_FAILED", "plafond");
        online.verify(1, postRequestedFor(urlEqualTo(CHAT)));
        jdbc.update("update ai_call set created_at = now() - interval '32 days'");
        assertThat(answer(id, "CLOUD", false)).contains("event:done");
    }

    @Test
    void sAdapteAuxReglagesRefuses() throws Exception {
        String other = provider("Exigeant", "/exigeant");
        String strict = model(other, "strict");
        String url = "/exigeant/chat/completions";
        online.stubFor(WireMock.post(url).atPriority(1).withRequestBody(matchingJsonPath("$.stream_options"))
                .willReturn(aResponse().withStatus(422).withBody("{\"detail\":[{\"loc\":[\"body\",\"stream_options\"]}]}")));
        online.stubFor(WireMock.post(url).atPriority(2).withRequestBody(matchingJsonPath("$.max_tokens"))
                .willReturn(aResponse().withStatus(400).withBody("{\"error\":{\"message\":\"Use 'max_completion_tokens' instead.\"}}")));
        online.stubFor(WireMock.post(url).atPriority(3).willReturn(events(
                "{\"choices\":[{\"delta\":{\"content\":[{\"type\":\"thinking\",\"thinking\":[{\"type\":\"text\",\"text\":\"caché\"}]}]}}]}",
                "{\"choices\":[{\"delta\":{\"reasoning_content\":\"caché\"}}]}",
                "{\"choices\":[{\"delta\":{\"content\":[{\"type\":\"text\",\"text\":\"Voilà.\"}]},\"finish_reason\":\"length\"}]}")));
        String id = start(null, "Question");
        assertThat(answer(id, answerJson("CLOUD", strict, false))).containsOnlyOnce("event:thinking").contains("Voilà.")
                .doesNotContain("caché");
        answer(id, answerJson("CLOUD", strict, false));
        // Le second envoi connaît déjà les bons réglages.
        online.verify(4, postRequestedFor(urlEqualTo(url)));
        send(get("/api/conversations/" + id), "").andExpect(jsonPath("$.messages[1].status").value("TRUNCATED"));
        // Sans compte de jetons, le coût est estimé.
        send(get("/api/cloud/calls"), "").andExpect(jsonPath("$[0].costEstimated").value(true));
    }

    @Test
    void signaleUneReponseCoupeeEtArreteALaDemande() throws Exception {
        online.stubFor(WireMock.post(CHAT).willReturn(aResponse().withHeader("Content-Type", "text/event-stream")
                .withBody("data: " + part("Début") + "\n\n")));
        String id = start(null, "Question");
        assertThat(answer(id, "CLOUD", false)).contains("Début", "a été coupée");
        send(get("/api/conversations/" + id), "").andExpect(jsonPath("$.messages[1].status").value("INTERRUPTED"));

        online.stubFor(WireMock.post(CHAT).willReturn(aResponse().withHeader("Content-Type", "text/event-stream")
                .withBody(("data: " + part("mot ") + "\n\n").repeat(50) + "data: [DONE]\n\n").withChunkedDribbleDelay(50, 10_000)));
        MvcResult pending = send(post("/api/conversations/" + id + "/answer"), answerJson("CLOUD", model, false))
                .andExpect(request().asyncStarted()).andReturn();
        await().atMost(Duration.ofSeconds(10)).until(() -> sse(pending).contains("event:token"));
        send(post("/api/conversations/" + id + "/stop"), "").andExpect(status().isNoContent());
        pending.getAsyncResult(3000);
        send(get("/api/cloud/calls"), "").andExpect(jsonPath("$[0].outcome").value("STOPPED"))
                .andExpect(jsonPath("$[0].cost").isNotEmpty());
    }

    @Test
    void compareUnModeleEnLigneSansRienDePersonnel() throws Exception {
        ollama.stubFor(WireMock.get("/api/tags").willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER)));
        send(post("/api/ai/benchmark"), "{\"cloudModels\":[\"%s\"]}".formatted(model)).andExpect(status().isAccepted());
        await().atMost(Duration.ofSeconds(20)).untilAsserted(() -> send(get("/api/ai/benchmark"), "")
                .andExpect(jsonPath("$.running").isEmpty()));
        send(get("/api/ai/benchmark"), "").andExpect(jsonPath("$.error").isEmpty())
                .andExpect(jsonPath("$.measures[0].model").value("Nuage, grand-modele"))
                .andExpect(jsonPath("$.measures[0].answers.length()").value(4));
        online.verify(4, postRequestedFor(urlEqualTo(CHAT)));
        assertThat(online.findAll(postRequestedFor(urlEqualTo(CHAT))))
                .noneMatch(request -> request.getBodyAsString().contains("Graphes") || request.getBodyAsString().contains("etudiant"));
        send(post("/api/ai/benchmark"), "{}").andExpect(status().isConflict());
    }

    // --- Outils

    private String route(String course, String question) throws Exception {
        String id = start(course, question);
        assertThat(answer(id, "AUTOMATIC", false)).contains("event:done");
        return JsonPath.read(body(send(get("/api/conversations/" + id), "")), "$.messages[1].route");
    }

    private void settings(String mode, String limit) throws Exception {
        send(put("/api/cloud/settings"), "{\"mode\":\"%s\",\"cloudModelId\":\"%s\",\"monthlyLimit\":%s}".formatted(mode, model, limit))
                .andExpect(status().isNoContent());
    }

    private void allow(String provider, String course) throws Exception {
        send(put("/api/cloud/providers/" + provider + "/courses/" + course), "").andExpect(status().isNoContent());
    }

    private String course(String title) throws Exception {
        return create("/api/subjects/" + subject + "/courses", "{\"title\":\"%s\",\"description\":\"\"}".formatted(title));
    }

    private String provider(String name, String path) throws Exception {
        return create("/api/cloud/providers", providerJson(name, online.baseUrl() + path + "/", KEY));
    }

    private static String providerJson(String name, String url, String key) {
        return "{\"name\":\"%s\",\"baseUrl\":\"%s\",\"apiKey\":\"%s\"}".formatted(name, url, key);
    }

    private String model(String provider, String name) throws Exception {
        return create("/api/cloud/providers/" + provider + "/models",
                "{\"name\":\"%s\",\"inputPrice\":2,\"outputPrice\":6}".formatted(name));
    }

    private static String part(String text) {
        return "{\"choices\":[{\"delta\":{\"content\":\"%s\"}}]}".formatted(text);
    }

    private static com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder events(String... parts) {
        return aResponse().withHeader("Content-Type", "text/event-stream")
                .withBody("data: " + String.join("\n\ndata: ", parts) + "\n\ndata: [DONE]\n\n");
    }

    private static void respond(String... parts) {
        online.stubFor(WireMock.post(CHAT).willReturn(events(parts)));
    }

    private String start(String course, String question) throws Exception {
        String scope = course == null ? "" : "\"courseId\":\"%s\",".formatted(course);
        return JsonPath.read(body(send(post("/api/conversations"), "{%s\"question\":\"%s\"}".formatted(scope, question))
                .andExpect(status().isCreated())), "$.conversation.id");
    }

    private String answer(String id, String mode, boolean wholeHistory) throws Exception {
        return answer(id, answerJson(mode, model, wholeHistory));
    }

    private String answer(String id, String json) throws Exception {
        MvcResult result = send(post("/api/conversations/" + id + "/answer"), json).andExpect(request().asyncStarted()).andReturn();
        result.getAsyncResult(10_000);
        mvc.perform(asyncDispatch(result)).andExpect(status().isOk());
        return sse(result);
    }

    private static String sse(MvcResult result) {
        return new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
    }

    private static String answerJson(String mode, String cloudModel, boolean wholeHistory) {
        return "{\"mode\":\"%s\",\"model\":\"qwen3:8b\",\"cloudModelId\":\"%s\",\"thinking\":false,\"documents\":false,\"wholeHistory\":%s}"
                .formatted(mode, cloudModel, wholeHistory);
    }

    private String create(String url, String json) throws Exception {
        return JsonPath.read(body(send(post(url), json).andExpect(status().isCreated())), "$.id");
    }

    private static String body(ResultActions result) throws Exception {
        return result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String body) throws Exception {
        return mvc.perform(request.session(session).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(body));
    }
}
