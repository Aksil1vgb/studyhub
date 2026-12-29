package fr.studyhub;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import tools.jackson.databind.json.JsonMapper;

/** Retour du travail du téléphone, quand l'ordinateur a avancé aussi. Le trajet complet est dans {@code e2e/telephone/}. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.analysis.automatic=false", "studyhub.search.automatic=false",
        "studyhub.files.directory=target/test-telephone"})
@AutoConfigureMockMvc
@Testcontainers
class PhoneProgressTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    private static final String QUESTION = """
            {"level":"KNOWLEDGE","statement":"Q","origin":"USER","edited":false,"source":null,
             "choices":[{"text":"a","correct":true,"explanation":""},{"text":"b","correct":false,"explanation":""}]}""";
    private static final String AT = "2026-12-29T10:00:00.000Z";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private JsonMapper json;

    private MockHttpSession session;
    private UUID owner;
    private UUID course;
    private final UUID device = UUID.randomUUID();
    private final List<Map<String, Object>> changes = new ArrayList<>();
    private long last;

    @BeforeEach
    void preparer() throws Exception {
        jdbc.update("delete from app_user");
        session = new MockHttpSession();
        mvc.perform(MockMvcRequestBuilders.post("/api/auth/setup").session(session).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"etudiant\",\"password\":\"mot-de-passe-solide\"}")).andExpect(status().isCreated());
        owner = jdbc.queryForObject("select id from app_user", UUID.class);
        course = course(owner);
    }

    // --- Révisions

    @Test
    void reunitLesRevisionsDansLOrdreEtRecalculeLaCarte() throws Exception {
        UUID card = card();
        review(card, 1, 3, "2026-12-20", "2026-12-20 10:00:00.123456+00");
        review(card, 2, 3, "2026-12-28", "2026-12-28 10:00:00+00");
        phoneReview(card, 1, "2026-12-24", "2026-12-24T10:00:00.000Z");
        send().andExpect(jsonPath("$.reviews").value(1));

        assertThat(jdbc.queryForList("select rating from flashcard_review order by number", Integer.class)).containsExactly(3, 1, 3);
        assertThat(jdbc.queryForList("select number from flashcard_review order by number", Integer.class)).containsExactly(1, 2, 3);
        LocalDate due = jdbc.queryForObject("select due_on from flashcard", LocalDate.class);

        // Même résultat que si tout avait été fait ici, dans l'ordre.
        UUID same = card();
        phoneReview(same, 3, "2026-12-20", "2026-12-20T10:00:00.000Z");
        phoneReview(same, 1, "2026-12-24", "2026-12-24T10:00:00.000Z");
        phoneReview(same, 3, "2026-12-28", "2026-12-28T10:00:00.000Z");
        send().andExpect(jsonPath("$.reviews").value(3));
        assertThat(jdbc.queryForObject("select due_on from flashcard where id = ?", LocalDate.class, same)).isEqualTo(due);
    }

    @Test
    void nAjouteRienDeuxFois() throws Exception {
        UUID card = card();
        phoneReview(card, 3, "2026-12-29", AT);
        time(100);
        send().andExpect(jsonPath("$.known").value(false)).andExpect(jsonPath("$.reviews").value(1));
        send().andExpect(jsonPath("$.known").value(true)).andExpect(jsonPath("$.reviews").value(0));
        // L'ordinateur a oublié l'import, par exemple après la restauration d'une vieille sauvegarde.
        jdbc.update("delete from phone_import");
        send().andExpect(jsonPath("$.reviews").value(0)).andExpect(jsonPath("$.seconds").value(0));
        assertThat(jdbc.queryForObject("select count(*) from flashcard_review", Integer.class)).isEqualTo(1);
    }

    @Test
    void compteCeQuiNAPlusSaPlaceIci() throws Exception {
        phoneReview(UUID.randomUUID(), 3, "2026-12-29", AT);
        note(UUID.randomUUID(), UUID.randomUUID(), "T", "texte", null, false);
        send().andExpect(jsonPath("$.missing").value(2)).andExpect(jsonPath("$.reviews").value(0));
    }

    // --- Temps

    @Test
    void ajouteSeulementLeTempsNouveau() throws Exception {
        jdbc.update("insert into study_time values (?, ?, '2026-12-29', 600)", owner, course);
        time(100);
        send().andExpect(jsonPath("$.seconds").value(100));
        time(250);
        send().andExpect(jsonPath("$.seconds").value(150));
        assertThat(jdbc.queryForObject("select seconds from study_time", Integer.class)).isEqualTo(850);
    }

    // --- Notes

    @Test
    void suitUneNoteQuiNAChangeQueSurLeTelephone() throws Exception {
        UUID id = noteHere("Ici", 4);
        note(id, course, "T", "Dehors", 4, false);
        send().andExpect(jsonPath("$.notes").value(1));
        // Suite écrite avant toute nouvelle copie : le téléphone en est encore à la version 4.
        note(id, course, "T", "Dehors, suite", 4, false);
        send();
        assertThat(notes()).containsExactly("T : Dehors, suite");
        note(id, course, "T", "", 4, true);
        send();
        assertThat(notes()).isEmpty();
    }

    @Test
    void gardeLesDeuxTextesDUneNoteChangeeDesDeuxCotes() throws Exception {
        UUID id = noteHere("Ici", 5);
        note(id, course, "T", "Dehors", 4, false);
        send();
        assertThat(notes()).containsExactlyInAnyOrder("T : Ici", "T (téléphone) : Dehors");
        note(id, course, "T", "Dehors, suite", 4, false);
        send();
        assertThat(notes()).containsExactlyInAnyOrder("T : Ici", "T : Dehors, suite");
        // Supprimée là-bas : le texte d'ici, que le téléphone n'a jamais vu, reste.
        note(id, course, "T", "", 4, true);
        send();
        assertThat(notes()).containsExactly("T : Ici");
    }

    @Test
    void neTouchePasALaNoteDUnAutre() throws Exception {
        UUID other = UUID.randomUUID();
        jdbc.update("insert into app_user (id, username, password_hash, created_at) values (?, 'autre', 'x', now())", other);
        UUID theirs = UUID.randomUUID();
        UUID theirCourse = course(other);
        jdbc.update("insert into course_note values (?, ?, ?, 'T', 'privé', 0, now(), now())", theirs, other, theirCourse);
        note(theirs, course, "T", "volé", 0, false);
        note(UUID.randomUUID(), theirCourse, "T", "intrus", null, false);
        send().andExpect(jsonPath("$.missing").value(1));
        assertThat(jdbc.queryForObject("select content from course_note where id = ?", String.class, theirs)).isEqualTo("privé");
        assertThat(jdbc.queryForObject("select count(*) from course_note where owner_id = ?", Integer.class, other)).isEqualTo(1);
        assertThat(notes()).containsExactly("T : volé");
    }

    // --- Exercices

    @Test
    void continueLEssaiCommenceIci() throws Exception {
        UUID exercise = exercise();
        UUID attempt = attemptHere(exercise, "Début", false);
        attempt(attempt, exercise, "Début et suite", "Début", false);
        send();
        assertThat(answersTo(exercise)).containsExactly("Début et suite");
        attempt(attempt, exercise, "Début, suite et fin", "Début", true);
        send();
        assertThat(answersTo(exercise)).containsExactly("Début, suite et fin");
        assertThat(jdbc.queryForObject("select result from exercise_attempt", String.class)).isEqualTo("SOLVED");
    }

    @Test
    void gardeLesDeuxReponsesAUnMemeExercice() throws Exception {
        UUID exercise = exercise();
        attemptHere(exercise, "Réponse d'ici", false);
        UUID outside = UUID.randomUUID();
        attempt(outside, exercise, "Réponse de dehors", "", false);
        send();
        assertThat(answersTo(exercise)).singleElement().asString().contains("Réponse d'ici", "Réponse de dehors");
        // Le téléphone continue et finit sans avoir reçu la réponse d'ici.
        attempt(outside, exercise, "Réponse de dehors, finie", "", true);
        send();
        assertThat(answersTo(exercise)).singleElement().asString().contains("Réponse d'ici").endsWith("Réponse de dehors, finie");
        assertThat(jdbc.queryForObject("select result from exercise_attempt", String.class)).isEqualTo("SOLVED");

        UUID second = exercise();
        UUID both = attemptHere(second, "Finie ici", true);
        attempt(both, second, "Finie dehors", "", true);
        send();
        assertThat(answersTo(second)).containsExactlyInAnyOrder("Finie ici", "Finie dehors");
    }

    // --- QCM et examens

    @Test
    void completeUneSerieEtNeRouvrePasCelleFinieIci() throws Exception {
        UUID started = UUID.randomUUID();
        quiz(started, null);
        answer(started, 1, "[0]");
        answer(started, 2, null);
        send().andExpect(jsonPath("$.quizzes").value(1));
        // La seconde question reçoit une réponse ici, puis le téléphone termine sans l'avoir vue.
        jdbc.update("update quiz_answer set chosen = '{1}', answered_at = now() where number = 2");
        quiz(started, AT);
        answer(started, 2, null);
        send();
        assertThat(jdbc.queryForList("select correct from quiz_answer order by number", Boolean.class)).containsExactly(true, false);
        assertThat(jdbc.queryForObject("select chosen::text from quiz_answer where number = 2", String.class)).isEqualTo("{1}");

        quiz(started, null);
        delete("quiz_attempt", started.toString());
        send();
        assertThat(jdbc.queryForObject("select count(*) from quiz_attempt where finished_at is not null", Integer.class)).isEqualTo(1);
    }

    @Test
    void ajouteUnExamenEtRefuseDEnOuvrirDeux() throws Exception {
        UUID done = UUID.randomUUID();
        exam(done, AT);
        item(done, "[0]");
        send().andExpect(jsonPath("$.exams").value(1));
        assertThat(jdbc.queryForObject("select score from exam_item", Double.class)).isEqualTo(1);

        jdbc.update("insert into exam (id, owner_id, title, minutes, started_at) values (?, ?, 'Ici', 60, now())", UUID.randomUUID(), owner);
        UUID card = card();
        phoneReview(card, 3, "2026-12-29", AT);
        exam(UUID.randomUUID(), null);
        perform().andExpect(status().isConflict());
        // Refusé en entier : le même fichier passe une fois l'examen d'ici terminé.
        assertThat(jdbc.queryForObject("select count(*) from flashcard_review", Integer.class)).isZero();
        jdbc.update("update exam set finished_at = now() where title = 'Ici'");
        send().andExpect(jsonPath("$.reviews").value(1)).andExpect(jsonPath("$.exams").value(1));
    }

    // --- Fichier

    @Test
    void refuseUnFichierAbimeSansRienChanger() throws Exception {
        UUID card = card();
        phoneReview(card, 3, "2026-12-29", AT);
        phoneReview(card, 9, "2026-12-29", "2026-12-29T11:00:00.000Z");
        perform().andExpect(status().isUnprocessableContent());
        UUID exam = UUID.randomUUID();
        changes.clear();
        phoneReview(card, 3, "2026-12-29", AT);
        exam(exam, AT);
        change("exam_item", exam + "|1", Map.of("exam_id", exam, "number", 1));
        perform().andExpect(status().isUnprocessableContent());
        changes.clear();
        change("flashcard_review", "x", null);
        perform().andExpect(status().isUnprocessableContent());
        post("{\"format\":2,\"device\":\"%s\",\"last\":1,\"changes\":[]}".formatted(device)).andExpect(status().isUnprocessableContent());
        post("{\"autre\":1}").andExpect(status().isUnprocessableContent());
        assertThat(jdbc.queryForObject("select count(*) from flashcard_review", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from phone_import", Integer.class)).isZero();
    }

    // --- Outils

    private UUID course(UUID who) {
        UUID subject = UUID.randomUUID();
        UUID id = UUID.randomUUID();
        jdbc.update("insert into subject (id, owner_id, name, color, icon, position, created_at, updated_at) values (?, ?, 'S', 'blue', 'book', 0, now(), now())", subject, who);
        jdbc.update("insert into course (id, owner_id, subject_id, title, position, created_at, updated_at) values (?, ?, ?, 'C', 0, now(), now())", id, who, subject);
        return id;
    }

    private UUID resource() {
        UUID id = UUID.randomUUID();
        jdbc.update("insert into learning_resource (id, owner_id, course_id, origin) values (?, ?, ?, 'USER')", id, owner, course);
        return id;
    }

    private UUID card() {
        UUID id = resource();
        jdbc.update("insert into flashcard (id, owner_id, question, answer, status) values (?, ?, 'q', 'r', 'KEPT')", id, owner);
        return id;
    }

    private UUID exercise() {
        UUID id = resource();
        jdbc.update("insert into exercise (id, owner_id, title, statement) values (?, ?, 'E', 'énoncé')", id, owner);
        return id;
    }

    private void review(UUID card, int number, int rating, String day, String at) {
        jdbc.update("insert into flashcard_review values (?, ?, ?, ?, ?::date, ?::timestamptz)", card, owner, number, rating, day, at);
    }

    private UUID noteHere(String content, int version) {
        UUID id = UUID.randomUUID();
        jdbc.update("insert into course_note values (?, ?, ?, 'T', ?, ?, now(), now())", id, owner, course, content, version);
        return id;
    }

    private UUID attemptHere(UUID exercise, String answer, boolean done) {
        UUID id = UUID.randomUUID();
        String at = done ? "now(), 'SOLVED', now()" : "null, null, null";
        jdbc.update("insert into exercise_attempt (id, owner_id, exercise_id, answer, revealed_at, result, finished_at) values (?, ?, ?, ?, "
                + at + ")", id, owner, exercise, answer);
        return id;
    }

    private List<String> notes() {
        return jdbc.queryForList("select title || ' : ' || content from course_note where owner_id = ?", String.class, owner);
    }

    private List<String> answersTo(UUID exercise) {
        return jdbc.queryForList("select answer from exercise_attempt where exercise_id = ?", String.class, exercise);
    }

    // Changements du téléphone. Un même contenu changé deux fois ne garde que le dernier, comme dans l'application.

    private void change(String table, String key, Object row) {
        changes.removeIf(c -> c.get("table").equals(table) && c.get("key").equals(key));
        Map<String, Object> change = new java.util.HashMap<>(Map.of("number", ++last, "table", table, "key", key));
        change.put("row", row instanceof String text ? json.readTree(text) : row);
        changes.add(change);
    }

    private void delete(String table, String key) {
        change(table, key, null);
    }

    private void phoneReview(UUID card, int rating, String day, String at) {
        change("flashcard_review", card + "|" + at, Map.of("flashcard_id", card, "rating", rating, "day", day, "reviewed_at", at));
    }

    private void time(int seconds) {
        change("study_time", course + "|2026-12-29|phone", Map.of("course_id", course, "day", "2026-12-29", "seconds", seconds, "phone", true));
    }

    private void note(UUID id, UUID in, String title, String content, Integer base, boolean deleted) {
        change("course_note", id.toString(), """
                {"id":"%s","course_id":"%s","title":"%s","content":"%s","version":9,"created_at":"%s","updated_at":"%s","base":%s,"deleted":%s}
                """.formatted(id, in, title, content, AT, AT, base, deleted));
    }

    private void attempt(UUID id, UUID exercise, String answer, String base, boolean done) {
        String end = done ? "\"" + AT + "\"" : "null";
        change("exercise_attempt", id.toString(), """
                {"id":"%s","exercise_id":"%s","answer":"%s","base":"%s","hint_seen":false,"review":null,"started_at":"%s",
                 "revealed_at":%s,"result":%s,"finished_at":%s}
                """.formatted(id, exercise, answer, base, AT, end, done ? "\"SOLVED\"" : "null", end));
    }

    private void quiz(UUID id, String end) {
        change("quiz_attempt", id.toString(), """
                {"id":"%s","course_id":"%s","immediate":false,"started_at":"%s","finished_at":%s}
                """.formatted(id, course, AT, end == null ? "null" : "\"" + end + "\""));
    }

    private void answer(UUID quiz, int number, String chosen) {
        change("quiz_answer", quiz + "|" + number, """
                {"attempt_id":"%s","number":%d,"question_id":"%s","content":%s,"chosen":%s,"correct":null,"answered_at":null}
                """.formatted(quiz, number, UUID.randomUUID(), QUESTION, chosen));
    }

    private void exam(UUID id, String end) {
        change("exam", id.toString(), """
                {"id":"%s","title":"Dehors","minutes":60,"started_at":"%s","finished_at":%s}
                """.formatted(id, AT, end == null ? "null" : "\"" + end + "\""));
    }

    private void item(UUID exam, String chosen) {
        change("exam_item", exam + "|1", """
                {"exam_id":"%s","number":1,"kind":"QUESTION","course_id":"%s","question_id":null,"exercise_id":null,"course":"C",
                 "content":%s,"chosen":%s,"answer":"","score":1,"evaluated_at":"%s"}
                """.formatted(exam, course, QUESTION, chosen, AT));
    }

    private ResultActions send() throws Exception {
        return perform().andExpect(status().isOk());
    }

    private ResultActions perform() throws Exception {
        return post(json.writeValueAsString(Map.of("format", 1, "device", device, "last", last, "changes", changes)));
    }

    private ResultActions post(String body) throws Exception {
        return mvc.perform(MockMvcRequestBuilders.post("/api/backup/phone")
                .contentType(MediaType.APPLICATION_JSON).content(body).session(session).with(csrf()));
    }
}
