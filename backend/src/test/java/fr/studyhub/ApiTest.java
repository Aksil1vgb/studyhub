package fr.studyhub;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import com.jayway.jsonpath.JsonPath;

import fr.studyhub.backup.BackupTables;
import fr.studyhub.document.DeletedFileCleaner;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Parcours de l'API sur une vraie base PostgreSQL, migrations comprises. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.analysis.automatic=false", "studyhub.search.automatic=false",
        "studyhub.files.directory=target/test-files",
        "studyhub.files.max-size=1MB"})
@AutoConfigureMockMvc
@Testcontainers
class ApiTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    private static final String PASSWORD = "mot-de-passe-solide";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private DeletedFileCleaner cleaner;

    private MockHttpSession session;

    @BeforeEach
    void creerLeCompte() throws Exception {
        jdbc.update("delete from app_user");
        session = new MockHttpSession();
        send(post("/api/auth/setup"), "{\"username\":\"etudiant\",\"password\":\"%s\"}".formatted(PASSWORD))
                .andExpect(status().isCreated());
    }

    // --- Connexion

    @Test
    void refuseLAccesSansConnexion() throws Exception {
        mvc.perform(get("/api/subjects")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/openapi")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/status")).andExpect(status().isOk())
                .andExpect(jsonPath("$.initialized").value(true))
                .andExpect(jsonPath("$.username").isEmpty());
    }

    @Test
    void refuseUneEcritureSansJetonCsrf() throws Exception {
        mvc.perform(post("/api/subjects").session(session).contentType(MediaType.APPLICATION_JSON)
                .content(subjectJson("Algo"))).andExpect(status().isForbidden());
    }

    @Test
    void nAutoriseQuUnSeulCompte() throws Exception {
        session = new MockHttpSession();
        send(post("/api/auth/setup"), "{\"username\":\"autre\",\"password\":\"%s\"}".formatted(PASSWORD))
                .andExpect(status().isConflict());
    }

    @Test
    void connexionEtDeconnexion() throws Exception {
        send(post("/api/auth/logout"), "").andExpect(status().isNoContent());
        session = new MockHttpSession();
        send(get("/api/subjects"), "").andExpect(status().isUnauthorized());
        login("mauvais").andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("Nom d’utilisateur ou mot de passe incorrect."));
        login(PASSWORD).andExpect(status().isOk()).andExpect(jsonPath("$.username").value("etudiant"));
        send(get("/api/subjects"), "").andExpect(status().isOk());
    }

    @Test
    void changeLeMotDePasse() throws Exception {
        String body = "{\"currentPassword\":\"%s\",\"newPassword\":\"nouveau-secret\"}";
        send(put("/api/auth/password"), body.formatted("faux")).andExpect(status().isConflict());
        send(put("/api/auth/password"), body.formatted(PASSWORD)).andExpect(status().isNoContent());
        session = new MockHttpSession();
        login(PASSWORD).andExpect(status().isUnauthorized());
        login("nouveau-secret").andExpect(status().isOk());
    }

    @Test
    void neConserveQueLEmpreinteDuMotDePasse() {
        assertThat(jdbc.queryForObject("select password_hash from app_user", String.class))
                .startsWith("{bcrypt}").doesNotContain(PASSWORD);
    }

    // --- Matières

    @Test
    void aucuneMatierePredefinie() throws Exception {
        send(get("/api/subjects"), "").andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void creeModifieEtSupprimeUneMatiere() throws Exception {
        String id = createSubject("  Histoire de l'art  ");
        send(get("/api/subjects/" + id), "").andExpect(jsonPath("$.name").value("Histoire de l'art"));
        send(put("/api/subjects/" + id),
                "{\"name\":\"Droit\",\"description\":\"L1\",\"color\":\"vert\",\"icon\":\"scale\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.color").value("vert"));
        send(delete("/api/subjects/" + id), "").andExpect(status().isNoContent());
        send(get("/api/subjects/" + id), "").andExpect(status().isNotFound());
    }

    @Test
    void signaleLesChampsInvalides() throws Exception {
        send(post("/api/subjects"), subjectJson("   ")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.errors.name").value("Donne un nom à la matière."));
    }

    @Test
    void reordonneLesMatieres() throws Exception {
        String a = createSubject("A");
        String b = createSubject("B");
        send(put("/api/subjects/order"), ids(b, a)).andExpect(status().isNoContent());
        assertThat(names("/api/subjects")).containsExactly("B", "A");
        send(put("/api/subjects/order"), ids(a)).andExpect(status().isConflict());
        send(put("/api/subjects/order"), ids(a, a)).andExpect(status().isConflict());
        assertThat(names("/api/subjects")).containsExactly("B", "A");
    }

    @Test
    void archiveEtRestaure() throws Exception {
        String a = createSubject("A");
        createSubject("B");
        String course = createCourse(a, null, "Cours de A");
        send(post("/api/subjects/" + a + "/archive"), "").andExpect(status().isNoContent());
        assertThat(names("/api/subjects")).containsExactly("B");
        assertThat(names("/api/subjects?archived=true")).containsExactly("A");
        send(get("/api/courses"), "").andExpect(jsonPath("$.length()").value(0));
        send(get("/api/courses/" + course), "").andExpect(status().isOk());
        send(post("/api/subjects/" + a + "/restore"), "").andExpect(status().isNoContent());
        assertThat(names("/api/subjects")).containsExactly("B", "A");
    }

    // --- Chapitres et cours

    @Test
    void organiseLesCoursAvecOuSansChapitre() throws Exception {
        String subject = createSubject("Systèmes");
        String processus = createChapter(subject, "Processus");
        String memoire = createChapter(subject, "Mémoire");
        String fork = createCourse(subject, processus, "fork");
        String libre = createCourse(subject, null, "Introduction");

        send(put("/api/subjects/" + subject + "/chapters/order"), ids(memoire, processus))
                .andExpect(status().isNoContent());
        send(put("/api/subjects/" + subject + "/courses/arrangement"), """
                {"groups":[{"chapterId":null,"courseIds":[]},{"chapterId":"%s","courseIds":["%s","%s"]}]}
                """.formatted(memoire, libre, fork)).andExpect(status().isNoContent());

        send(get("/api/subjects/" + subject + "/outline"), "")
                .andExpect(jsonPath("$.subject.courseCount").value(2))
                .andExpect(jsonPath("$.chapters[0].title").value("Mémoire"))
                .andExpect(jsonPath("$.courses[0].title").value("Introduction"))
                .andExpect(jsonPath("$.courses[0].chapterId").value(memoire))
                .andExpect(jsonPath("$.courses[1].title").value("fork"));
    }

    @Test
    void supprimerUnChapitreConserveSesCours() throws Exception {
        String subject = createSubject("Systèmes");
        String chapter = createChapter(subject, "Processus");
        String course = createCourse(subject, chapter, "fork");
        send(delete("/api/chapters/" + chapter), "").andExpect(status().isNoContent());
        send(get("/api/courses/" + course), "").andExpect(status().isOk())
                .andExpect(jsonPath("$.chapterId").isEmpty());
    }

    @Test
    void refuseLeChapitreDUneAutreMatiere() throws Exception {
        String a = createSubject("A");
        String chapterOfB = createChapter(createSubject("B"), "Chapitre de B");
        send(post("/api/subjects/" + a + "/courses"),
                "{\"title\":\"X\",\"chapterId\":\"%s\"}".formatted(chapterOfB)).andExpect(status().isConflict());
    }

    @Test
    void modifieDeplaceEtSupprimeUnCours() throws Exception {
        String subject = createSubject("A");
        String chapter = createChapter(subject, "Ch");
        String course = createCourse(subject, null, "Brouillon");
        send(put("/api/courses/" + course),
                "{\"title\":\"Final\",\"description\":\"d\",\"chapterId\":\"%s\"}".formatted(chapter))
                .andExpect(jsonPath("$.title").value("Final")).andExpect(jsonPath("$.chapterId").value(chapter));
        send(delete("/api/courses/" + course), "").andExpect(status().isNoContent());
        send(get("/api/courses/" + course), "").andExpect(status().isNotFound());
    }

    @Test
    void supprimerUneMatiereSupprimeSonContenu() throws Exception {
        String subject = createSubject("A");
        createCourse(subject, createChapter(subject, "Ch"), "Cours");
        send(delete("/api/subjects/" + subject), "").andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("select (select count(*) from course) + (select count(*) from chapter)",
                Integer.class)).isZero();
    }

    @Test
    void neDonnePasAccesAuxDonneesDUnAutreCompte() throws Exception {
        UUID stranger = UUID.randomUUID();
        UUID subject = UUID.randomUUID();
        UUID chapter = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        jdbc.update("insert into app_user values (?, 'autre', 'x', now())", stranger);
        jdbc.update("insert into subject values (?, ?, 'Privée', '', 'bleu', 'book', 0, null, now(), now())",
                subject, stranger);
        jdbc.update("insert into chapter values (?, ?, ?, 'Privé', 0, now(), now())", chapter, stranger, subject);
        jdbc.update("insert into course values (?, ?, ?, ?, 'Privé', '', 0, now(), now())",
                course, stranger, subject, chapter);

        send(get("/api/subjects"), "").andExpect(jsonPath("$.length()").value(0));
        send(get("/api/courses"), "").andExpect(jsonPath("$.length()").value(0));
        for (String url : List.of("/api/subjects/" + subject, "/api/subjects/" + subject + "/outline",
                "/api/courses/" + course)) {
            send(get(url), "").andExpect(status().isNotFound());
        }
        for (String url : List.of("/api/subjects/" + subject, "/api/chapters/" + chapter, "/api/courses/" + course)) {
            send(delete(url), "").andExpect(status().isNotFound());
        }
        send(post("/api/subjects/" + subject + "/chapters"), "{\"title\":\"X\"}").andExpect(status().isNotFound());
        send(post("/api/subjects/" + subject + "/courses"), "{\"title\":\"X\"}").andExpect(status().isNotFound());
        send(put("/api/chapters/" + chapter), "{\"title\":\"X\"}").andExpect(status().isNotFound());
        send(put("/api/courses/" + course), "{\"title\":\"X\"}").andExpect(status().isNotFound());
    }

    // --- Notes

    @Test
    void ecritUneNoteEtRefuseUneVersionPerimee() throws Exception {
        String course = createCourse(createSubject("A"), null, "Cours");
        String note = created(send(post("/api/courses/" + course + "/notes"), ""));
        String body = "{\"title\":\"%s\",\"content\":\"# Plan\",\"version\":%d}";
        send(put("/api/notes/" + note), body.formatted("Première", 0)).andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1));
        send(put("/api/notes/" + note), body.formatted("Perdue", 0)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONCURRENT_CHANGE"));
        send(put("/api/notes/" + note), body.formatted("a\\u0000b", 1)).andExpect(status().isBadRequest());
        send(get("/api/courses/" + course + "/notes"), "").andExpect(jsonPath("$[0].title").value("Première"))
                .andExpect(jsonPath("$[0].content").value("# Plan"));
        send(delete("/api/notes/" + note), "").andExpect(status().isNoContent());
        send(get("/api/courses/" + course + "/notes"), "").andExpect(jsonPath("$.length()").value(0));
    }

    // --- Documents

    @Test
    void importeUnPdfEtLeRendALIdentique() throws Exception {
        String course = createCourse(createSubject("A"), null, "Cours");
        byte[] pdf = pdf(3, null);
        String id = created(upload(course, "TD", "C:\\Cours\\TD_1 été.pdf", pdf));
        send(get("/api/documents/" + id), "").andExpect(jsonPath("$.title").value("TD 1 été"))
                .andExpect(jsonPath("$.originalName").value("TD_1 été.pdf"))
                .andExpect(jsonPath("$.format").value("PDF")).andExpect(jsonPath("$.role").value("TD"))
                .andExpect(jsonPath("$.pageCount").value(3)).andExpect(jsonPath("$.sizeBytes").value(pdf.length));
        send(get("/api/documents/" + id + "/file"), "").andExpect(content().contentType("application/pdf"))
                .andExpect(header().string("Content-Disposition", startsWith("inline")))
                .andExpect(content().bytes(pdf));
        send(get("/api/documents/" + id + "/file?download=true"), "")
                .andExpect(header().string("Content-Disposition", startsWith("attachment")));
        send(get("/api/documents/" + id + "/file").header("Range", "bytes=0-4"), "")
                .andExpect(status().isPartialContent()).andExpect(content().string("%PDF-"));
        send(get("/api/documents/counts"), "").andExpect(jsonPath("$['" + course + "']").value(1));
    }

    @Test
    void reconnaitLesFormatsParLeurContenu() throws Exception {
        String course = createCourse(createSubject("A"), null, "Cours");
        upload(course, "COURS", "a.docx", zip("word/document.xml")).andExpect(jsonPath("$.format").value("DOCX"));
        upload(course, "COURS", "a.pptx", zip("ppt/presentation.xml")).andExpect(jsonPath("$.format").value("PPTX"));
        // L'extension ment : c'est le contenu qui décide.
        upload(course, "COURS", "a.txt", pdf(1, null)).andExpect(jsonPath("$.format").value("PDF"));
        // Encodage historique de Windows, rendu en UTF-8.
        String text = created(upload(course, "ANNEXE", "a.md", "# Été".getBytes("windows-1252")));
        assertThat(send(get("/api/documents/" + text + "/text"), "").andReturn().getResponse()
                .getContentAsString(StandardCharsets.UTF_8)).isEqualTo("# Été");
        send(get("/api/documents/" + text + "/file"), "")
                .andExpect(header().string("Content-Disposition", startsWith("attachment")));
    }

    @Test
    void accepteUnPdfAbimeSansInventerDeNombreDePages() throws Exception {
        String course = createCourse(createSubject("A"), null, "Cours");
        upload(course, "COURS", "a.pdf", "%PDF-1.7 illisible".getBytes()).andExpect(status().isCreated())
                .andExpect(jsonPath("$.pageCount").isEmpty());
    }

    @Test
    void refuseLesFichiersInutilisablesSansRienGarder() throws Exception {
        String course = createCourse(createSubject("A"), null, "Cours");
        long before = storedFiles();
        Map<String, byte[]> refused = Map.of("vide.pdf", new byte[0], "faux.pdf", "MZ programme".getBytes(),
                "archive.docx", zip("autre.xml"), "binaire.txt", new byte[] {'a', 0, 'b'},
                "protege.pdf", pdf(1, "secret"), "gros.txt", new byte[1024 * 1024 + 1]);
        for (var file : refused.entrySet()) {
            upload(course, "COURS", file.getKey(), file.getValue()).andExpect(status().isUnprocessableContent())
                    .andExpect(jsonPath("$.code").value("UNUSABLE_FILE"));
        }
        upload(course, "INCONNU", "a.pdf", pdf(1, null)).andExpect(status().isBadRequest());
        upload(UUID.randomUUID().toString(), "COURS", "a.pdf", pdf(1, null)).andExpect(status().isNotFound());
        send(get("/api/courses/" + course + "/documents"), "").andExpect(jsonPath("$.length()").value(0));
        assertThat(storedFiles()).isEqualTo(before);
    }

    @Test
    void refuseUnDoublonDansLeMemeCoursSeulement() throws Exception {
        String subject = createSubject("A");
        String course = createCourse(subject, null, "Un");
        byte[] pdf = pdf(1, null);
        upload(course, "COURS", "a.pdf", pdf).andExpect(status().isCreated());
        upload(course, "TD", "b.pdf", pdf).andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("Ce fichier est déjà dans le cours, sous le nom « a »."));
        upload(createCourse(subject, null, "Deux"), "COURS", "a.pdf", pdf).andExpect(status().isCreated());
    }

    @Test
    void renommeEtDeplaceUnDocument() throws Exception {
        String subject = createSubject("A");
        String from = createCourse(subject, null, "Un");
        String to = createCourse(subject, null, "Deux");
        String id = created(upload(from, "COURS", "a.pdf", pdf(1, null)));
        send(put("/api/documents/" + id), documentJson(to, "Corrigé", "CORRECTION")).andExpect(status().isOk());
        send(get("/api/courses/" + from + "/documents"), "").andExpect(jsonPath("$.length()").value(0));
        send(get("/api/courses/" + to + "/documents"), "").andExpect(jsonPath("$[0].title").value("Corrigé"))
                .andExpect(jsonPath("$[0].role").value("CORRECTION"));
        send(put("/api/documents/" + id), documentJson(to, " ", "COURS")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors.title").exists());
    }

    @Test
    void supprimerEffaceAussiLesFichiersDuDisque() throws Exception {
        cleaner.clean();
        long before = storedFiles();
        String subject = createSubject("A");
        String course = createCourse(subject, null, "Un");
        String id = created(upload(course, "COURS", "a.pdf", pdf(1, null)));
        upload(course, "COURS", "b.pdf", pdf(2, null)).andExpect(status().isCreated());
        assertThat(storedFiles()).isEqualTo(before + 2);
        send(delete("/api/documents/" + id), "").andExpect(status().isNoContent());
        cleaner.clean();
        assertThat(storedFiles()).isEqualTo(before + 1);
        // La suppression de la matière emporte ses cours, leurs documents, puis les fichiers.
        send(delete("/api/subjects/" + subject), "").andExpect(status().isNoContent());
        cleaner.clean();
        assertThat(storedFiles()).isEqualTo(before);
    }

    @Test
    void neDonnePasAccesAuxDocumentsNiAuxNotesDUnAutreCompte() throws Exception {
        String course = createCourse(createSubject("A"), null, "Un");
        String document = created(upload(course, "COURS", "a.pdf", pdf(1, null)));
        String note = created(send(post("/api/courses/" + course + "/notes"), ""));
        // Un second compte ne peut pas se créer par l'API : on change le propriétaire directement en base.
        UUID stranger = UUID.randomUUID();
        jdbc.update("insert into app_user values (?, 'autre', 'x', now())", stranger);
        jdbc.execute("set session_replication_role = replica; "
                + String.join("", List.of("subject", "course", "course_note", "document", "document_version").stream()
                        .map(t -> "update %s set owner_id = '%s'; ".formatted(t, stranger)).toList())
                + "set session_replication_role = default");

        for (String url : List.of("/api/courses/" + course + "/documents", "/api/courses/" + course + "/notes",
                "/api/documents/" + document, "/api/documents/" + document + "/file",
                "/api/documents/" + document + "/text")) {
            send(get(url), "").andExpect(status().isNotFound());
        }
        send(get("/api/documents/counts"), "").andExpect(jsonPath("$.length()").value(0));
        send(delete("/api/documents/" + document), "").andExpect(status().isNotFound());
        send(delete("/api/notes/" + note), "").andExpect(status().isNotFound());
        send(put("/api/notes/" + note), "{\"title\":\"\",\"content\":\"\",\"version\":0}")
                .andExpect(status().isNotFound());
        send(post("/api/courses/" + course + "/notes"), "").andExpect(status().isNotFound());
        upload(course, "COURS", "b.pdf", pdf(2, null)).andExpect(status().isNotFound());
    }

    // --- Activité

    @Test
    void cumuleLeTempsDEtudeParJour() throws Exception {
        String course = createCourse(createSubject("A"), null, "Cours");
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        send(post("/api/activity"), activityJson(course, today, 30)).andExpect(status().isNoContent());
        send(post("/api/activity"), activityJson(course, today, 45)).andExpect(status().isNoContent());
        send(post("/api/activity"), activityJson(course, today, 121)).andExpect(status().isBadRequest());
        send(post("/api/activity"), activityJson(course, today.minusDays(3), 30)).andExpect(status().isConflict());
        send(post("/api/activity"), activityJson(UUID.randomUUID().toString(), today, 30))
                .andExpect(status().isNotFound());
        send(get("/api/activity?since=" + today.minusDays(6)), "").andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].courseId").value(course)).andExpect(jsonPath("$[0].seconds").value(75))
                .andExpect(jsonPath("$[0].day").value(today.toString()));
        send(get("/api/activity?since=" + today.plusDays(1)), "").andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void retientLaDernierePageEtLesDocumentsRecents() throws Exception {
        String course = createCourse(createSubject("A"), null, "Cours");
        String first = created(upload(course, "COURS", "a.pdf", pdf(9, null)));
        String second = created(upload(course, "COURS", "b.pdf", pdf(2, null)));
        send(get("/api/documents/recent"), "").andExpect(jsonPath("$.length()").value(0));
        send(put("/api/documents/" + second + "/reading"), "{\"page\":1}").andExpect(status().isNoContent());
        send(put("/api/documents/" + first + "/reading"), "{\"page\":3}").andExpect(status().isNoContent());
        send(put("/api/documents/" + first + "/reading"), "{\"page\":7}").andExpect(status().isNoContent());
        send(put("/api/documents/" + first + "/reading"), "{\"page\":0}").andExpect(status().isBadRequest());
        send(get("/api/documents/recent"), "").andExpect(jsonPath("$[0].id").value(first))
                .andExpect(jsonPath("$[0].lastPage").value(7)).andExpect(jsonPath("$[1].id").value(second));
        created(send(post("/api/courses/" + course + "/notes"), ""));
        send(get("/api/notes/recent"), "").andExpect(jsonPath("$.length()").value(1));
    }

    // --- Sauvegarde

    @Test
    void chaqueTableMetierEstSauvegardee() {
        assertThat(jdbc.queryForList("select table_name from information_schema.columns "
                + "where table_schema = 'public' and column_name = 'owner_id'", String.class))
                .as("ajoute toute nouvelle table à BackupTables, dans l'ordre de ses dépendances")
                .containsExactlyInAnyOrderElementsOf(Stream.of(BackupTables.IN_ORDER, BackupTables.RECOMPUTED, BackupTables.EXCLUDED,
                        List.of("backup_record")).flatMap(List::stream).toList());
    }

    @Test
    void restaureToutDansUneInstallationNeuve() throws Exception {
        String subject = createSubject("Droit : L1/S1");
        String chapter = createChapter(subject, "Chapitre");
        String course = createCourse(subject, chapter, "Cours");
        byte[] pdf = pdf(2, null);
        String document = created(upload(course, "TD", "été.pdf", pdf));
        send(put("/api/documents/" + document + "/reading"), "{\"page\":2}");
        String note = created(send(post("/api/courses/" + course + "/notes"), ""));
        send(put("/api/notes/" + note), "{\"title\":\"N\",\"content\":\"l1\\nl2 é\",\"version\":0}");
        send(post("/api/activity"), activityJson(course, LocalDate.now(ZoneOffset.UTC), 60));
        List<String> before = snapshot(subject, course);
        send(get("/api/backup"), "").andExpect(jsonPath("$.lastBackupAt").isEmpty());
        byte[] backup = backup();
        send(get("/api/backup"), "").andExpect(jsonPath("$.lastBackupAt").isNotEmpty());

        // Lisible sans StudyHub, avec des noms valables sous Windows.
        Map<String, byte[]> entries = unzip(backup);
        assertThat(entries.get("Mes cours/Droit _ L1_S1/Chapitre/Cours/TD/été.pdf")).isEqualTo(pdf);
        assertThat(entries.get("Mes cours/Droit _ L1_S1/Chapitre/Cours/NOTES/N.md")).asString(StandardCharsets.UTF_8)
                .isEqualTo("l1\nl2 é");
        assertThat(entries.get("studyhub.json")).asString().doesNotContain("bcrypt");

        Path file = Path.of("target/test-files", jdbc.queryForObject("select id::text from document_version", String.class));
        assertThat(file).exists();

        // Autre installation : nouveau compte, aucun fichier sur le disque.
        creerLeCompte();
        cleaner.clean();
        assertThat(file).doesNotExist();
        restore(backup).andExpect(status().isNoContent());
        assertThat(snapshot(subject, course)).isEqualTo(before);
        cleaner.clean();
        send(get("/api/documents/" + document + "/file"), "").andExpect(content().bytes(pdf));
        send(get("/api/backup"), "").andExpect(jsonPath("$.safetyCopy").isEmpty());
    }

    @Test
    void remplaceLesDonneesActuellesEtEnGardeUneCopie() throws Exception {
        String subject = createSubject("Avant");
        String document = created(upload(createCourse(subject, null, "C"), "COURS", "a.pdf", pdf(1, null)));
        byte[] backup = backup();
        // Supprimé juste avant la restauration : l'effacement différé ne doit pas emporter le fichier restauré.
        send(delete("/api/documents/" + document), "").andExpect(status().isNoContent());
        createSubject("Après");
        restore(backup).andExpect(status().isNoContent());
        cleaner.clean();
        assertThat(names("/api/subjects")).containsExactly("Avant");
        send(get("/api/documents/" + document + "/file"), "").andExpect(status().isOk());

        byte[] copy = send(get("/api/backup/safety-copy"), "").andExpect(status().isOk()).andReturn().getResponse()
                .getContentAsByteArray();
        restore(copy).andExpect(status().isNoContent());
        assertThat(names("/api/subjects")).containsExactly("Avant", "Après");
        send(delete("/api/backup/safety-copy"), "").andExpect(status().isNoContent());
        send(get("/api/backup/safety-copy"), "").andExpect(status().isNotFound());
    }

    @Test
    void refuseUneSauvegardeAbimeeSansRienChanger() throws Exception {
        String course = createCourse(createSubject("Intacte"), null, "C");
        String document = created(upload(course, "COURS", "a.pdf", pdf(1, null)));
        Map<String, byte[]> good = unzip(backup());
        cleaner.clean();
        long files = storedFiles();
        String pdfPath = good.keySet().stream().filter(k -> k.endsWith("a.pdf")).findFirst().orElseThrow();
        String manifest = new String(good.get("studyhub.json"), StandardCharsets.UTF_8);

        restore("pas un zip".getBytes()).andExpect(status().isUnprocessableContent());
        restore(zip("autre.txt")).andExpect(status().isUnprocessableContent());
        restore(rezip(good, pdfPath, null)).andExpect(status().isUnprocessableContent());
        restore(rezip(good, pdfPath, pdf(3, null))).andExpect(status().isUnprocessableContent());
        restore(rezip(good, "donnees/course.jsonl", "{\"id\":".getBytes())).andExpect(status().isUnprocessableContent());
        // Lignes valides une à une, mais un cours sans sa matière : la base refuse, tout est annulé.
        restore(rezip(good, "donnees/subject.jsonl", new byte[0])).andExpect(status().isUnprocessableContent());
        restore(rezip(good, "studyhub.json", manifest.replaceAll("\"schema\":\\d+", "\"schema\":999").getBytes()))
                .andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.detail").value(
                        startsWith("Cette sauvegarde vient d'une version plus récente")));

        cleaner.clean();
        assertThat(names("/api/subjects")).containsExactly("Intacte");
        send(get("/api/documents/" + document + "/file"), "").andExpect(status().isOk());
        send(delete("/api/backup/safety-copy"), "");
        assertThat(storedFiles()).isEqualTo(files);
    }

    @Test
    void signaleUnFichierDisparuAuLieuDeFaireUneSauvegardeIncomplete() throws Exception {
        String course = createCourse(createSubject("A"), null, "C");
        created(upload(course, "COURS", "perdu.pdf", pdf(1, null)));
        String version = jdbc.queryForObject("select id::text from document_version", String.class);
        Files.delete(Path.of("target/test-files", version));
        send(post("/api/backup"), "").andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value(startsWith("Le fichier du document « perdu »")));
    }

    // --- Outils

    private byte[] backup() throws Exception {
        send(post("/api/backup"), "").andExpect(status().isOk());
        return send(get("/api/backup/file"), "").andExpect(status().isOk()).andReturn().getResponse()
                .getContentAsByteArray();
    }

    private ResultActions restore(byte[] archive) throws Exception {
        return mvc.perform(post("/api/backup/restore").contentType("application/zip").content(archive)
                .session(session).with(csrf()));
    }

    /** Tout ce que l'interface montre, sous forme de texte. */
    private List<String> snapshot(String subject, String course) throws Exception {
        List<String> result = new ArrayList<>();
        for (String url : List.of("/api/subjects/" + subject + "/outline", "/api/courses/" + course + "/documents",
                "/api/courses/" + course + "/notes", "/api/documents/recent", "/api/activity?since=2020-01-01")) {
            result.add(send(get(url), "").andExpect(status().isOk()).andReturn().getResponse()
                    .getContentAsString(StandardCharsets.UTF_8));
        }
        return result;
    }

    private static Map<String, byte[]> unzip(byte[] archive) throws Exception {
        Map<String, byte[]> entries = new LinkedHashMap<>();
        try (var zip = new ZipInputStream(new ByteArrayInputStream(archive))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null;) {
                entries.put(entry.getName(), zip.readAllBytes());
            }
        }
        return entries;
    }

    /** Même archive avec une entrée remplacée, ou retirée si {@code content} est nul. */
    private static byte[] rezip(Map<String, byte[]> entries, String name, byte[] content) throws Exception {
        var out = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(out)) {
            for (var entry : entries.entrySet()) {
                byte[] bytes = entry.getKey().equals(name) ? content : entry.getValue();
                if (bytes != null) {
                    zip.putNextEntry(new ZipEntry(entry.getKey()));
                    zip.write(bytes);
                }
            }
        }
        return out.toByteArray();
    }

    private static String activityJson(String course, LocalDate day, int seconds) {
        return "{\"courseId\":\"%s\",\"day\":\"%s\",\"seconds\":%d}".formatted(course, day, seconds);
    }

    private ResultActions upload(String course, String role, String name, byte[] content) throws Exception {
        return mvc.perform(multipart("/api/courses/" + course + "/documents")
                .file(new MockMultipartFile("file", name, "application/octet-stream", content))
                .param("role", role).session(session).with(csrf()));
    }

    private static byte[] pdf(int pages, String password) throws Exception {
        try (var pdf = new PDDocument(); var out = new ByteArrayOutputStream()) {
            for (int i = 0; i < pages; i++) {
                pdf.addPage(new PDPage());
            }
            if (password != null) {
                pdf.protect(new StandardProtectionPolicy(password, password, new AccessPermission()));
            }
            pdf.save(out);
            return out.toByteArray();
        }
    }

    private static byte[] zip(String entry) throws Exception {
        var out = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(out)) {
            zip.putNextEntry(new ZipEntry(entry));
            zip.write('x');
        }
        return out.toByteArray();
    }

    /** Tout fichier restant, réception comprise. */
    private static long storedFiles() throws Exception {
        try (var files = Files.walk(Path.of("target/test-files"))) {
            return files.filter(Files::isRegularFile).count();
        }
    }

    private static String documentJson(String course, String title, String role) {
        return "{\"courseId\":\"%s\",\"title\":\"%s\",\"role\":\"%s\"}".formatted(course, title, role);
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String body) throws Exception {
        return mvc.perform(request.session(session).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions login(String password) throws Exception {
        return send(post("/api/auth/login"), "{\"username\":\"Etudiant\",\"password\":\"%s\"}".formatted(password));
    }

    private String createSubject(String name) throws Exception {
        return created(send(post("/api/subjects"), subjectJson(name)));
    }

    private String createChapter(String subject, String title) throws Exception {
        return created(send(post("/api/subjects/" + subject + "/chapters"), "{\"title\":\"%s\"}".formatted(title)));
    }

    private String createCourse(String subject, String chapter, String title) throws Exception {
        String chapterJson = chapter == null ? "null" : "\"" + chapter + "\"";
        return created(send(post("/api/subjects/" + subject + "/courses"),
                "{\"title\":\"%s\",\"chapterId\":%s}".formatted(title, chapterJson)));
    }

    private static String created(ResultActions result) throws Exception {
        return JsonPath.read(result.andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(),
                "$.id");
    }

    private List<String> names(String url) throws Exception {
        return JsonPath.read(send(get(url), "").andReturn().getResponse().getContentAsString(), "$[*].name");
    }

    private static String subjectJson(String name) {
        return "{\"name\":\"%s\",\"description\":\"\",\"color\":\"bleu\",\"icon\":\"book-open\"}".formatted(name);
    }

    private static String ids(String... ids) {
        return "{\"ids\":[\"" + String.join("\",\"", ids) + "\"]}";
    }
}
