package fr.studyhub;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.jayway.jsonpath.JsonPath;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import tools.jackson.databind.json.JsonMapper;

/** Examens blancs et suivi de progression, sans aucun modèle. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.files.directory=target/test-examens"})
@AutoConfigureMockMvc
@Testcontainers
class ExamTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    private static final String PROGRESS = "/api/progress?zone=Europe/Paris";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;

    private MockHttpSession session;
    private String subject;
    private String graphs;
    private String systems;

    @BeforeEach
    void preparer() throws Exception {
        jdbc.update("delete from app_user");
        session = new MockHttpSession();
        send(post("/api/auth/setup"), "{\"username\":\"etudiant\",\"password\":\"mot-de-passe-solide\"}")
                .andExpect(status().isCreated());
        subject = id(send(post("/api/subjects"),
                "{\"name\":\"Informatique\",\"description\":\"\",\"color\":\"bleu\",\"icon\":\"livre\"}"));
        graphs = course("Graphes");
        systems = course("Systèmes");
    }

    @Test
    void neMontreAucuneCorrectionPendantLExamen() throws Exception {
        question(graphs, "Q1");
        exercise(graphs, "SECRET-CORRECTION");

        String exam = body(start(List.of(graphs), 1, 1).andExpect(status().isCreated())
                .andExpect(jsonPath("$.summary.secondsLeft").value(greaterThan(1700)))
                .andExpect(jsonPath("$.courses", hasSize(0)))
                .andExpect(jsonPath("$.items[0].question.correct").isEmpty())
                .andExpect(jsonPath("$.items[0].question.choices[0].correct").isEmpty())
                .andExpect(jsonPath("$.items[0].question.choices[0].explanation").isEmpty())
                .andExpect(jsonPath("$.items[1].exercise.solution").isEmpty()));

        assertThat(exam).doesNotContain("SECRET");
        String id = JsonPath.read(exam, "$.summary.id");
        assertThat(body(answer(id, 1, "{\"chosen\":[0]}"))).doesNotContain("SECRET");
        // Rien n'est compté dans la progression avant la fin.
        send(get(PROGRESS), "").andExpect(jsonPath("$.courses[0].standing.answers").value(0));
    }

    @Test
    void enregistreCorrigeEtNote() throws Exception {
        question(graphs, "Q1");
        question(systems, "Q2");
        question(systems, "Q3");
        exercise(graphs, "Solution");
        String id = JsonPath.read(body(start(List.of(graphs, systems), 3, 1)), "$.summary.id");

        String exam = body(send(get("/api/exams/" + id), ""));
        for (int number = 1; number <= 3; number++) {
            boolean graph = JsonPath.<String>read(exam, "$.items[%d].course".formatted(number - 1)).equals("Graphes");
            answer(id, number, "{\"chosen\":[%d]}".formatted(rank(exam, number, false))).andExpect(status().isOk());
            // La réponse se change jusqu'à la fin.
            if (graph) {
                answer(id, number, "{\"chosen\":[%d]}".formatted(rank(exam, number, true))).andExpect(status().isOk());
            }
        }
        answer(id, 4, "{\"answer\":\"Ma démonstration\"}").andExpect(jsonPath("$.items[3].answer").value("Ma démonstration"))
                .andExpect(jsonPath("$.summary.answered").value(4));
        evaluate(id, 4, "SOLVED").andExpect(status().isConflict());

        send(post("/api/exams/" + id + "/finish"), "").andExpect(status().isOk())
                .andExpect(jsonPath("$.summary.grade").isEmpty())
                .andExpect(jsonPath("$.summary.pending").value(1))
                .andExpect(jsonPath("$.points").value(1.0))
                .andExpect(jsonPath("$.total").value(8))
                .andExpect(jsonPath("$.items[3].exercise.solution.solution").value("Solution"));
        answer(id, 1, "{\"chosen\":[0]}").andExpect(status().isConflict());
        evaluate(id, 1, "SOLVED").andExpect(status().isConflict());

        // 1 + 5 points sur 8.
        evaluate(id, 4, "SOLVED").andExpect(jsonPath("$.summary.grade").value(15.0))
                .andExpect(jsonPath("$.courses[?(@.title == 'Graphes')].weak").value(false))
                .andExpect(jsonPath("$.courses[?(@.title == 'Systèmes')].weak").value(true));
        // Une évaluation se corrige : 1 + 2,5 points.
        evaluate(id, 4, "PARTLY").andExpect(jsonPath("$.summary.grade").value(8.8));

        send(get(PROGRESS), "").andExpect(status().isOk())
                .andExpect(jsonPath("$.courses[?(@.title == 'Graphes')].standing.answers").value(2))
                .andExpect(jsonPath("$.courses[?(@.title == 'Graphes')].standing.recentPoints").value(1.5))
                .andExpect(jsonPath("$.courses[?(@.title == 'Graphes')].standing.status").value("IN_PROGRESS"))
                .andExpect(jsonPath("$.weeks", hasSize(8)))
                .andExpect(jsonPath("$.weeks[7].answers").value(4));
        send(get("/api/courses/" + systems + "/progress?zone=Europe/Paris"), "")
                .andExpect(jsonPath("$.courses", hasSize(1)))
                .andExpect(jsonPath("$.courses[0].skills.KNOWLEDGE.answers").value(2))
                .andExpect(jsonPath("$.weeks[7].answers").value(2));
    }

    @Test
    void termineToutSeulQuandLeTempsEstEcoule() throws Exception {
        question(graphs, "Q1");
        String exam = body(start(List.of(graphs), 1, 0));
        String id = JsonPath.read(exam, "$.summary.id");
        answer(id, 1, "{\"chosen\":[%d]}".formatted(rank(exam, 1, true))).andExpect(status().isOk());
        start(List.of(graphs), 1, 0).andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value(containsString("déjà en cours")));

        jdbc.update("update exam set started_at = started_at - interval '2 hours'");

        answer(id, 1, "{\"chosen\":[]}").andExpect(status().isConflict());
        // La page était fermée : la réponse enregistrée compte, et la fin est celle prévue.
        send(get("/api/exams/" + id), "").andExpect(jsonPath("$.summary.grade").value(20.0))
                .andExpect(jsonPath("$.summary.secondsLeft").isEmpty());
        assertThat(jdbc.queryForObject("select finished_at = started_at + interval '30 minutes' from exam", Boolean.class)).isTrue();
        start(List.of(graphs), 1, 0).andExpect(status().isCreated());
    }

    @Test
    void repartitEntreLesCoursEtChangeDeQuestions() throws Exception {
        for (int i = 1; i <= 6; i++) {
            question(graphs, "G" + i);
        }
        question(systems, "S1");
        question(systems, "S2");
        exercise(systems, "");

        send(get("/api/exams/pool"), "").andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[0].questions.KNOWLEDGE").value(6))
                // Un exercice sans correction ne peut pas être évalué.
                .andExpect(jsonPath("$[1].exercises").isEmpty()).andExpect(jsonPath("$[1].unrated").value(0));

        String first = body(start(List.of(graphs, systems), 4, 0));
        assertThat(JsonPath.<List<String>>read(first, "$.items[*].course")).filteredOn("Graphes"::equals).hasSize(2);
        send(post("/api/exams/" + JsonPath.read(first, "$.summary.id") + "/finish"), "");
        List<String> asked = JsonPath.read(first, "$.items[?(@.course == 'Graphes')].question.statement");
        List<String> next = JsonPath.read(body(start(List.of(graphs), 4, 0)), "$.items[*].question.statement");
        assertThat(next).doesNotContainAnyElementsOf(asked);

        jdbc.update("delete from exam");
        start(List.of(graphs), 7, 0).andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value(containsString("6 questions sur 7")));
        start(List.of(graphs), 0, 0).andExpect(status().isConflict());
        start(List.of(UUID.randomUUID().toString()), 1, 0).andExpect(status().isConflict());
    }

    @Test
    void gardeLExamenSansLeCoursEtRespecteLeProprietaire() throws Exception {
        question(graphs, "Q1");
        String id = JsonPath.read(body(start(List.of(graphs), 1, 0)), "$.summary.id");
        send(post("/api/exams/" + id + "/finish"), "").andExpect(jsonPath("$.summary.grade").value(0.0));
        send(delete("/api/courses/" + graphs), "").andExpect(status().isNoContent());

        send(get("/api/exams/" + id), "").andExpect(jsonPath("$.items[0].courseId").isEmpty())
                .andExpect(jsonPath("$.items[0].question.questionId").isEmpty())
                .andExpect(jsonPath("$.items[0].course").value("Graphes"));
        send(get(PROGRESS), "").andExpect(jsonPath("$.courses", hasSize(1)));

        UUID other = UUID.randomUUID();
        jdbc.update("insert into app_user (id, username, password_hash, created_at) values (?, 'autre', 'x', now())", other);
        UUID foreign = UUID.randomUUID();
        jdbc.update("insert into exam (id, owner_id, title, minutes, started_at) values (?, ?, 'Autre', 30, now())", foreign, other);
        send(get("/api/exams/" + foreign), "").andExpect(status().isNotFound());
        send(post("/api/exams/" + foreign + "/finish"), "").andExpect(status().isNotFound());
        send(delete("/api/exams/" + foreign), "").andExpect(status().isNotFound());
        send(delete("/api/exams/" + id), "").andExpect(status().isNoContent());
        send(get("/api/exams"), "").andExpect(jsonPath("$", hasSize(0)));
    }

    @Test
    void prevoitLesRevisions() throws Exception {
        for (int i = 0; i < 3; i++) {
            send(post("/api/courses/" + graphs + "/flashcards"),
                    "{\"question\":\"Q%d\",\"answer\":\"R\",\"explanation\":\"\"}".formatted(i)).andExpect(status().isCreated());
        }
        List<UUID> cards = jdbc.queryForList("select id from flashcard", UUID.class);
        jdbc.update("update flashcard set due_on = current_date - 9, stability = 1, difficulty = 5 where id = ?", cards.get(0));
        jdbc.update("update flashcard set due_on = current_date + 3, stability = 1, difficulty = 5 where id = ?", cards.get(1));

        send(get("/api/progress?zone=UTC"), "")
                .andExpect(jsonPath("$.courses[0].cards.cards").value(3))
                .andExpect(jsonPath("$.courses[0].cards.fresh").value(1))
                .andExpect(jsonPath("$.courses[0].cards.due").value(1))
                .andExpect(jsonPath("$.courses[0].cards.late").value(1))
                .andExpect(jsonPath("$.courses[1].cards").isEmpty())
                .andExpect(jsonPath("$.planned", hasSize(2)))
                .andExpect(jsonPath("$.planned[0].cards").value(1));
        send(get("/api/progress?zone=Mars/Olympus"), "").andExpect(status().isBadRequest());
    }

    private ResultActions start(List<String> courses, int questions, int exercises) throws Exception {
        return send(post("/api/exams"), JsonMapper.shared().writeValueAsString(Map.of("title", "Blanc", "courseIds", courses,
                "questions", questions, "levels", List.of("KNOWLEDGE"), "exercises", exercises, "minutes", 30, "shuffled", true)));
    }

    private ResultActions answer(String exam, int number, String answer) throws Exception {
        return send(put("/api/exams/%s/answers/%d".formatted(exam, number)), answer);
    }

    private ResultActions evaluate(String exam, int number, String result) throws Exception {
        return send(put("/api/exams/%s/results/%d".formatted(exam, number)), "{\"result\":\"%s\"}".formatted(result));
    }

    /** Rang du choix juste ou d'un choix faux : le juste s'appelle « bon ». */
    private static int rank(String exam, int number, boolean right) {
        List<String> choices = JsonPath.read(exam, "$.items[%d].question.choices[*].text".formatted(number - 1));
        int good = choices.indexOf("bon");
        return right ? good : (good + 1) % choices.size();
    }

    private void question(String course, String statement) throws Exception {
        send(post("/api/courses/" + course + "/quiz/questions"), """
                {"level":"KNOWLEDGE","statement":"%s","choices":[
                 {"text":"bon","correct":true,"explanation":"SECRET"},{"text":"mauvais","correct":false,"explanation":"SECRET"},
                 {"text":"autre","correct":false,"explanation":"SECRET"}]}""".formatted(statement)).andExpect(status().isCreated());
    }

    private void exercise(String course, String solution) throws Exception {
        send(post("/api/courses/" + course + "/exercises"), """
                {"title":"Exercice","statement":"Démontre.","difficulty":null,"notions":[],"hint":"SECRET","method":"",
                 "solution":"%s","mistakes":""}""".formatted(solution)).andExpect(status().isCreated());
    }

    private String course(String title) throws Exception {
        return id(send(post("/api/subjects/" + subject + "/courses"),
                "{\"title\":\"%s\",\"description\":\"\",\"chapterId\":null}".formatted(title)));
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
