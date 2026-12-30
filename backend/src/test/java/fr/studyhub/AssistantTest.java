package fr.studyhub;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.matchingJsonPath;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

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

/** Conversations et comparatif, avec un faux Ollama : aucun modèle n'est nécessaire. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.analysis.automatic=false", "studyhub.search.automatic=false",
        "studyhub.files.directory=target/test-files"})
@AutoConfigureMockMvc
@Testcontainers
class AssistantTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    // Compressée, une réponse lente n'arriverait qu'à la fin. Ollama ne compresse pas.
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

    private static final String MODEL = "qwen3:8b";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;

    private MockHttpSession session;

    @BeforeEach
    void preparer() throws Exception {
        jdbc.update("delete from app_user");
        session = new MockHttpSession();
        send(post("/api/auth/setup"), "{\"username\":\"etudiant\",\"password\":\"mot-de-passe-solide\"}")
                .andExpect(status().isCreated());
        ollama.resetAll();
        ollama.stubFor(WireMock.get("/api/version").willReturn(okJson("{\"version\":\"0.40.1\"}")));
        ollama.stubFor(WireMock.get("/api/ps").willReturn(okJson("""
                {"models":[{"name":"qwen3:8b","size":6000,"size_vram":5400,"context_length":8192}]}""")));
        ollama.stubFor(WireMock.get("/api/tags").willReturn(okJson("""
                {"models":[
                  {"name":"qwen3:8b","size":5200,"digest":"a","details":{"parameter_size":"8.2B","quantization_level":"Q4_K_M"}},
                  {"name":"petit:1b","size":900,"digest":"b","details":{"parameter_size":"1B","quantization_level":"Q4_0"}},
                  {"name":"qwen3-embedding:0.6b","size":600,"digest":"c","details":{}},
                  {"name":"gros:480b-cloud","size":1,"digest":"d","remote_host":"https://ollama.com","details":{}}
                ]}""")));
        capabilities("qwen3:8b", "\"completion\",\"thinking\"");
        capabilities("petit:1b", "\"completion\"");
        capabilities("qwen3-embedding:0.6b", "\"embedding\"");
        capabilities("gros:480b-cloud", "\"completion\"");
        ollama.stubFor(WireMock.post("/api/generate").willReturn(okJson("{\"done\":true}")));
        respond(text("Bonjour "), text("à toi."), end("stop"));
    }

    // --- Modèles

    @Test
    void neListeQueLesModelesDeConversationLocaux() throws Exception {
        send(get("/api/ai/status"), "").andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(true))
                .andExpect(jsonPath("$.version").value("0.40.1"))
                .andExpect(jsonPath("$.models[*].name").value(contains("petit:1b", MODEL)))
                .andExpect(jsonPath("$.models[1].thinking").value(true))
                .andExpect(jsonPath("$.models[1].loaded.gpuPercent").value(90))
                .andExpect(jsonPath("$.defaultModel").value(MODEL));
    }

    @Test
    void retientLeModeleParDefautEtRefuseUnModeleCloud() throws Exception {
        send(put("/api/ai/default-model"), "{\"model\":\"petit:1b\"}").andExpect(status().isNoContent());
        send(get("/api/ai/status"), "").andExpect(jsonPath("$.defaultModel").value("petit:1b"));
        send(put("/api/ai/default-model"), "{\"model\":\"gros:480b-cloud\"}").andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("AI_MODEL_MISSING"));
        String id = start("Question");
        send(post("/api/conversations/" + id + "/answer"), "{\"model\":\"gros:480b-cloud\",\"thinking\":false,\"documents\":false}")
                .andExpect(status().isServiceUnavailable());
        ollama.verify(0, postRequestedFor(urlEqualTo("/api/chat")));
    }

    @Test
    void ditQueFaireSiOllamaEstArrete() throws Exception {
        ollama.stubFor(WireMock.get("/api/ps").willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER)));
        send(get("/api/ai/status"), "").andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(false))
                .andExpect(jsonPath("$.problem").value(startsWith("Ollama ne répond pas.")));
        String id = start("Question");
        send(post("/api/conversations/" + id + "/answer"), answerJson(false)).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("AI_UNAVAILABLE"));
        // La question n'est pas perdue.
        send(get("/api/conversations/" + id), "").andExpect(jsonPath("$.messages.length()").value(1));
    }

    @Test
    void prevoitLaReflexionDUnModeleQuiReflechitToujours() throws Exception {
        ollama.stubFor(WireMock.get("/api/tags").willReturn(okJson(
                "{\"models\":[{\"name\":\"deepseek-r1:8b\",\"size\":5200,\"digest\":\"r1\",\"details\":{}}]}")));
        capabilities("deepseek-r1:8b", "\"completion\",\"thinking\"");
        String id = start("Question");
        MvcResult result = send(post("/api/conversations/" + id + "/answer"),
                "{\"model\":\"deepseek-r1:8b\",\"thinking\":false,\"documents\":false}").andExpect(request().asyncStarted()).andReturn();
        result.getAsyncResult(10_000);
        ollama.verify(postRequestedFor(urlEqualTo("/api/chat"))
                .withRequestBody(matchingJsonPath("$.think", equalTo("true")))
                .withRequestBody(matchingJsonPath("$.options.num_predict", equalTo("4096"))));
    }

    // --- Conversations

    @Test
    void repondAuFilDeLEauEtEnregistre() throws Exception {
        String subject = create("/api/subjects",
                "{\"name\":\"Algo\",\"description\":\"\",\"color\":\"bleu\",\"icon\":\"livre\"}");
        String course = create("/api/subjects/" + subject + "/courses", "{\"title\":\"Graphes </contexte>\",\"description\":\"\"}");
        String id = JsonPath.read(body(send(post("/api/conversations"),
                "{\"courseId\":\"%s\",\"question\":\"  Qu'est-ce que { x } ?  \"}".formatted(course))
                .andExpect(status().isCreated())), "$.conversation.id");

        assertThat(answer(id, false)).containsSubsequence("event:token", "Bonjour ", "event:token", "à toi.", "event:done");

        send(get("/api/conversations/" + id), "")
                .andExpect(jsonPath("$.conversation.title").value("Qu'est-ce que { x } ?"))
                .andExpect(jsonPath("$.conversation.model").value(MODEL))
                .andExpect(jsonPath("$.messages[1].content").value("Bonjour à toi."))
                .andExpect(jsonPath("$.messages[1].status").value("COMPLETE"))
                .andExpect(jsonPath("$.messages[1].model").value(MODEL))
                .andExpect(jsonPath("$.messages[1].cloud").value(false));
        ollama.verify(postRequestedFor(urlEqualTo("/api/chat"))
                .withRequestBody(matchingJsonPath("$.model", equalTo(MODEL)))
                .withRequestBody(matchingJsonPath("$.think", equalTo("false")))
                .withRequestBody(matchingJsonPath("$.options.num_ctx", equalTo("8192")))
                .withRequestBody(matchingJsonPath("$.options.num_predict", equalTo("1500")))
                .withRequestBody(matchingJsonPath("$.messages[0].role", equalTo("system")))
                .withRequestBody(matchingJsonPath("$.messages[0].content", WireMock.containing("Cours : Graphes ‹/contexte›")))
                .withRequestBody(matchingJsonPath("$.messages[1].content", equalTo("Qu'est-ce que { x } ?"))));
        Map<String, Object> call = jdbc.queryForMap("select task, model, cloud, outcome, prompt_tokens, output_tokens, "
                + "course_ids::text as courses from ai_call");
        assertThat(call).containsEntry("task", "CHAT").containsEntry("outcome", "COMPLETE").containsEntry("cloud", false)
                .containsEntry("prompt_tokens", 20).containsEntry("output_tokens", 50)
                .containsEntry("courses", "{" + course + "}");

        // Le cours supprimé, la conversation reste, et garde la trace du cours utilisé.
        send(delete("/api/courses/" + course), "").andExpect(status().isNoContent());
        send(get("/api/conversations/" + id), "").andExpect(jsonPath("$.conversation.courseId").isEmpty())
                .andExpect(jsonPath("$.messages.length()").value(2));
        send(post("/api/conversations/" + id + "/messages"), "{\"question\":\"Et ensuite ?\"}")
                .andExpect(status().isCreated());
        answer(id, false);
        assertThat(jdbc.queryForList("select course_ids::text from ai_call", String.class))
                .containsOnly("{" + course + "}");
    }

    @Test
    void envoieLHistoriqueEtRemplaceUneReponseRecommencee() throws Exception {
        String id = start("Un");
        answer(id, false);
        send(post("/api/conversations/" + id + "/messages"), "{\"question\":\"Deux\"}").andExpect(status().isCreated());
        answer(id, false);
        respond(text("Autre réponse."), end("length"));
        answer(id, false);
        send(get("/api/conversations/" + id), "")
                .andExpect(jsonPath("$.messages[*].content").value(
                        contains("Un", "Bonjour à toi.", "Deux", "Autre réponse.")))
                .andExpect(jsonPath("$.messages[3].status").value("TRUNCATED"));
        ollama.verify(2, postRequestedFor(urlEqualTo("/api/chat"))
                .withRequestBody(matchingJsonPath("$.messages.length()", equalTo("4")))
                .withRequestBody(matchingJsonPath("$.messages[2].role", equalTo("assistant")))
                .withRequestBody(matchingJsonPath("$.messages[3].content", equalTo("Deux"))));
    }

    @Test
    void retireLesEchangesLesPlusAnciensQuandLaConversationEstLongue() throws Exception {
        String id = start("Début " + "a".repeat(7900));
        answer(id, false);
        for (int i = 0; i < 2; i++) {
            send(post("/api/conversations/" + id + "/messages"), "{\"question\":\"%s\"}".formatted("b".repeat(7900)));
            answer(id, false);
        }
        assertThat(ollama.findAll(postRequestedFor(urlEqualTo("/api/chat"))).getLast().getBodyAsString())
                .contains("bbb").doesNotContain("Début");
    }

    @Test
    void annonceLaReflexionSansLaMontrer() throws Exception {
        respond("{\"message\":{\"role\":\"assistant\",\"content\":\"\",\"thinking\":\"secret\"},\"done\":false}",
                "{\"message\":{\"role\":\"assistant\",\"content\":\"\",\"thinking\":\"secret\"},\"done\":false}",
                text("Voilà."), end("stop"));
        String id = start("Question");
        assertThat(answer(id, true)).containsOnlyOnce("event:thinking").contains("Voilà.").doesNotContain("secret");
        ollama.verify(postRequestedFor(urlEqualTo("/api/chat"))
                .withRequestBody(matchingJsonPath("$.think", equalTo("true")))
                .withRequestBody(matchingJsonPath("$.options.num_predict", equalTo("4096"))));
    }

    @Test
    void gardeLaQuestionSiLeModeleEchoue() throws Exception {
        ollama.stubFor(WireMock.post("/api/chat").willReturn(
                aResponse().withStatus(500).withBody("{\"error\":\"model requires more system memory\"}")));
        String id = start("Question");
        assertThat(answer(id, false)).contains("event:error", "AI_FAILED").doesNotContain("event:done");
        send(get("/api/conversations/" + id), "").andExpect(jsonPath("$.messages.length()").value(1));
        assertThat(jdbc.queryForObject("select outcome from ai_call", String.class)).isEqualTo("FAILED");
        ollama.verify(1, postRequestedFor(urlEqualTo("/api/chat")));
    }

    @Test
    void arreteLaReponseEtGardeLeDebut() throws Exception {
        slowAnswer();
        String id = start("Question");
        MvcResult pending = send(post("/api/conversations/" + id + "/answer"), answerJson(false))
                .andExpect(request().asyncStarted()).andReturn();
        await().atMost(Duration.ofSeconds(10)).until(() -> sse(pending).contains("event:token"));
        send(post("/api/conversations/" + id + "/answer"), answerJson(false)).andExpect(status().isConflict());
        send(post("/api/conversations/" + id + "/messages"), "{\"question\":\"Trop tôt\"}").andExpect(status().isConflict());

        long start = System.nanoTime();
        send(post("/api/conversations/" + id + "/stop"), "").andExpect(status().isNoContent());
        pending.getAsyncResult(5000);
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(2));
        assertThat(sse(pending)).contains("event:done");
        send(get("/api/conversations/" + id), "")
                .andExpect(jsonPath("$.messages[1].status").value("INTERRUPTED"))
                .andExpect(jsonPath("$.messages[1].content").value(startsWith("Bonjour")));
    }

    @Test
    void laisseUneAutrePageSuivreLaReponseEnCours() throws Exception {
        slowAnswer();
        String id = start("Question");
        send(get("/api/conversations/" + id), "").andExpect(jsonPath("$.answering").value(false));
        send(get("/api/conversations/" + id + "/answer"), "").andExpect(status().isNoContent());
        MvcResult first = send(post("/api/conversations/" + id + "/answer"), answerJson(false))
                .andExpect(request().asyncStarted()).andReturn();
        await().atMost(Duration.ofSeconds(10)).until(() -> sse(first).split("event:token").length > 3);

        send(get("/api/conversations/" + id), "").andExpect(jsonPath("$.answering").value(true));
        MvcResult second = send(get("/api/conversations/" + id + "/answer"), "")
                .andExpect(request().asyncStarted()).andReturn();
        // Le texte déjà écrit arrive d'un coup, après le nom du modèle.
        assertThat(sse(second)).containsSubsequence("event:route", MODEL, "event:token", "Bonjour Bonjour ");

        send(post("/api/conversations/" + id + "/stop"), "").andExpect(status().isNoContent());
        first.getAsyncResult(5000);
        second.getAsyncResult(5000);
        assertThat(sse(second)).contains("event:done");
        String saved = JsonPath.read(body(send(get("/api/conversations/" + id), "")
                .andExpect(jsonPath("$.answering").value(false))), "$.messages[1].content");
        assertThat(received(second)).isEqualTo(received(first)).startsWith(saved);
        send(get("/api/conversations/" + id + "/answer"), "").andExpect(status().isNoContent());
    }

    @Test
    void previentQuandLaPageEstFermeeAvantLaFin() throws Exception {
        String watched = start("Suivie");
        answer(watched, false);
        send(get("/api/notifications"), "").andExpect(jsonPath("$.length()").value(0));

        slowAnswer();
        String id = start("Quittée");
        MvcResult page = send(post("/api/conversations/" + id + "/answer"), answerJson(false))
                .andExpect(request().asyncStarted()).andReturn();
        await().atMost(Duration.ofSeconds(10)).until(() -> sse(page).contains("event:token"));
        // Le navigateur ferme la connexion.
        page.getRequest().getAsyncContext().complete();
        await().atMost(Duration.ofSeconds(20)).untilAsserted(() -> send(get("/api/notifications"), "")
                .andExpect(jsonPath("$[0].title").value("L'assistant a répondu")).andExpect(jsonPath("$[0].detail").value("Quittée"))
                .andExpect(jsonPath("$[0].link").value("/assistant/" + id)));
    }

    /** Texte complet reçu par une page. */
    private static String received(MvcResult result) {
        return Pattern.compile("\\{\"text\":\"([^\"]*)\"}").matcher(sse(result)).results()
                .map(found -> found.group(1)).collect(Collectors.joining());
    }

    @Test
    void renommeChangeDeCoursEtSupprime() throws Exception {
        String subject = create("/api/subjects",
                "{\"name\":\"Algo\",\"description\":\"\",\"color\":\"bleu\",\"icon\":\"livre\"}");
        String id = start("Question");
        send(put("/api/conversations/" + id), "{\"title\":\"Titre\",\"subjectId\":\"%s\"}".formatted(subject))
                .andExpect(status().isOk()).andExpect(jsonPath("$.subjectId").value(subject));
        send(get("/api/conversations"), "").andExpect(jsonPath("$[0].title").value("Titre"));
        send(post("/api/conversations"), "{\"question\":\" \"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors.question").value("Écris ta question."));
        send(delete("/api/conversations/" + id), "").andExpect(status().isNoContent());
        send(get("/api/conversations/" + id), "").andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("select count(*) from conversation_message", Integer.class)).isZero();
    }

    @Test
    void neDonnePasAccesAuxConversationsDUnAutreCompte() throws Exception {
        String id = start("Privé");
        jdbc.update("insert into app_user (id, username, password_hash, created_at) "
                + "values (gen_random_uuid(), 'autre', 'x', now())");
        jdbc.execute("alter table conversation_message drop constraint message_conversation_fk");
        try {
            jdbc.update("update conversation set owner_id = (select id from app_user where username = 'autre')");
            for (var request : List.of(get("/api/conversations/" + id), delete("/api/conversations/" + id),
                    post("/api/conversations/" + id + "/stop"))) {
                send(request, "").andExpect(status().isNotFound());
            }
            send(post("/api/conversations/" + id + "/messages"), "{\"question\":\"x\"}").andExpect(status().isNotFound());
            send(post("/api/conversations/" + id + "/answer"), answerJson(false)).andExpect(status().isNotFound());
            send(put("/api/conversations/" + id), "{\"title\":\"x\"}").andExpect(status().isNotFound());
            send(get("/api/conversations"), "").andExpect(jsonPath("$.length()").value(0));
        } finally {
            jdbc.update("delete from conversation_message");
            jdbc.execute("alter table conversation_message add constraint message_conversation_fk "
                    + "foreign key (conversation_id, owner_id) references conversation (id, owner_id) on delete cascade");
        }
    }

    // --- Comparatif

    @Test
    void mesureLesModelesInstalles() throws Exception {
        send(post("/api/ai/benchmark"), "{\"models\":[\"qwen3:8b\",\"petit:1b\"]}").andExpect(status().isAccepted());
        await().atMost(Duration.ofSeconds(20)).untilAsserted(() -> send(get("/api/ai/benchmark"), "")
                .andExpect(jsonPath("$.running").isEmpty()));
        // 50 jetons en 2 secondes par question, d'après les durées données par Ollama.
        send(get("/api/ai/benchmark"), "").andExpect(jsonPath("$.error").isEmpty())
                .andExpect(jsonPath("$.measures.length()").value(2))
                .andExpect(jsonPath("$.measures[?(@.model=='qwen3:8b')].tokensPerSecond").value(25.0))
                .andExpect(jsonPath("$.measures[?(@.model=='qwen3:8b')].loadMs").value(3000))
                .andExpect(jsonPath("$.measures[?(@.model=='qwen3:8b')].gpuPercent").value(90))
                .andExpect(jsonPath("$.measures[0].answers.length()").value(4))
                .andExpect(jsonPath("$.measures[0].answers[0].text").value("Bonjour à toi."));
        // La réflexion n'est demandée qu'au modèle qui sait réfléchir, pour la seule question prévue.
        ollama.verify(1, postRequestedFor(urlEqualTo("/api/chat"))
                .withRequestBody(matchingJsonPath("$.think", equalTo("true")))
                .withRequestBody(matchingJsonPath("$.model", equalTo(MODEL))));
    }

    @Test
    void refuseUneQuestionPendantUnComparatifPuisLArrete() throws Exception {
        slowAnswer();
        String id = start("Question");
        send(post("/api/ai/benchmark"), "{\"models\":[\"qwen3:8b\"]}").andExpect(status().isAccepted());
        send(get("/api/ai/benchmark"), "").andExpect(jsonPath("$.running.model").value(MODEL))
                .andExpect(jsonPath("$.running.total").value(4));
        send(post("/api/conversations/" + id + "/answer"), answerJson(false)).andExpect(status().isConflict());
        send(post("/api/ai/benchmark/stop"), "").andExpect(status().isNoContent());
        await().atMost(Duration.ofSeconds(5)).untilAsserted(() -> send(get("/api/ai/benchmark"), "")
                .andExpect(jsonPath("$.running").isEmpty()));
        send(get("/api/ai/benchmark"), "").andExpect(jsonPath("$.measures.length()").value(0));
    }

    // --- Outils

    private static void capabilities(String model, String values) {
        ollama.stubFor(WireMock.post("/api/show").withRequestBody(matchingJsonPath("$.model", equalTo(model)))
                .willReturn(okJson("{\"capabilities\":[" + values + "]}")));
    }

    private static void respond(String... lines) {
        ollama.stubFor(WireMock.post("/api/chat").willReturn(aResponse()
                .withHeader("Content-Type", "application/x-ndjson").withBody(String.join("\n", lines) + "\n")));
    }

    /** Dix secondes de rédaction. */
    private static void slowAnswer() {
        String[] lines = new String[50];
        Arrays.fill(lines, text("Bonjour "));
        ollama.stubFor(WireMock.post("/api/chat").willReturn(aResponse()
                .withHeader("Content-Type", "application/x-ndjson")
                .withBody(String.join("\n", lines) + "\n" + end("stop") + "\n").withChunkedDribbleDelay(50, 10_000)));
    }

    private static String text(String content) {
        return "{\"model\":\"m\",\"created_at\":\"2026-01-01T00:00:00Z\",\"message\":{\"role\":\"assistant\",\"content\":\"%s\"},\"done\":false}"
                .formatted(content);
    }

    private static String end(String reason) {
        return ("{\"model\":\"m\",\"created_at\":\"2026-01-01T00:00:00Z\",\"message\":{\"role\":\"assistant\",\"content\":\"\"},"
                + "\"done\":true,\"done_reason\":\"%s\",\"total_duration\":5000000000,\"load_duration\":3000000000,"
                + "\"prompt_eval_count\":20,\"prompt_eval_duration\":100000000,\"eval_count\":50,\"eval_duration\":2000000000}")
                .formatted(reason);
    }

    private String start(String question) throws Exception {
        return JsonPath.read(body(send(post("/api/conversations"), "{\"question\":\"%s\"}".formatted(question))
                .andExpect(status().isCreated())), "$.conversation.id");
    }

    private String answer(String id, boolean thinking) throws Exception {
        MvcResult result = send(post("/api/conversations/" + id + "/answer"), answerJson(thinking))
                .andExpect(request().asyncStarted()).andReturn();
        result.getAsyncResult(10_000);
        mvc.perform(asyncDispatch(result)).andExpect(status().isOk());
        return sse(result);
    }

    private static String sse(MvcResult result) {
        return new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
    }

    private static String answerJson(boolean thinking) {
        return "{\"model\":\"%s\",\"thinking\":%s,\"documents\":false}".formatted(MODEL, thinking);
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
