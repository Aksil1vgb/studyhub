package fr.studyhub.notification;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import fr.studyhub.notification.Notice.Kind;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.analysis.automatic=false", "studyhub.search.automatic=false",
        "studyhub.files.directory=target/test-notifications"})
@Testcontainers
class NotificationsTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    @Autowired
    private Notifications notifications;
    @Autowired
    private JdbcTemplate jdbc;

    private final UUID owner = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();
    private final UUID course = UUID.randomUUID();

    @BeforeEach
    void preparer() {
        jdbc.update("delete from app_user");
        jdbc.update("insert into app_user values (?, 'etudiant', 'x', now()), (?, 'autre', 'x', now())", owner, stranger);
        UUID subject = UUID.randomUUID();
        jdbc.update("insert into subject values (?, ?, 'Matière', '', 'bleu', 'book', 0, null, now(), now())", subject, owner);
        jdbc.update("insert into course values (?, ?, ?, null, 'Graphes', '', 0, now(), now())", course, owner, subject);
    }

    private Notice notice(String topic, boolean failed, String title, String detail) {
        return new Notice(owner, topic, Kind.QUIZ, failed, title, detail, "/", null);
    }

    private void readAll() {
        notifications.read(owner, notifications.list(owner).getFirst().createdAt());
    }

    @Test
    void remplaceCelleDuMemeSujetEtLaRemonte() {
        notifications.add(notice("a", false, "Un", ""));
        notifications.add(notice("b", false, "Deux", ""));
        readAll();
        notifications.add(notice("a", false, "Trois", ""));
        assertThat(notifications.list(owner)).extracting(Notifications.View::title).containsExactly("Trois", "Deux");
        assertThat(notifications.list(owner)).extracting(Notifications.View::read).containsExactly(false, true);
    }

    @Test
    void neTouchePasACeQuiEstArriveEntreTemps() {
        notifications.add(notice("a", false, "Affichée", ""));
        var shown = notifications.list(owner).getFirst().createdAt();
        notifications.add(notice("b", false, "Arrivée depuis", ""));
        notifications.read(owner, shown);
        assertThat(notifications.list(owner)).extracting(Notifications.View::read).containsExactly(false, true);
        notifications.clear(owner, shown);
        assertThat(notifications.list(owner)).extracting(Notifications.View::title).containsExactly("Arrivée depuis");
    }

    @Test
    void neRepetePasUnEchecDejaVu() {
        notifications.add(notice("a", true, "Échec", "Raison"));
        readAll();
        notifications.add(notice("a", true, "Échec", "Raison"));
        assertThat(notifications.list(owner).getFirst().read()).isTrue();
        notifications.add(notice("a", true, "Échec", "Autre raison"));
        assertThat(notifications.list(owner).getFirst().read()).isFalse();
    }

    @Test
    void uneActualisationNeSignaleRienEtGardeCeQuiResteAVoir() {
        notifications.add(notice("a", false, "Fait", "12 révisions"));
        var before = notifications.list(owner).getFirst().createdAt();
        notifications.refresh(notice("a", false, "Fait", "Rien de nouveau."));
        assertThat(notifications.list(owner)).singleElement().satisfies(view -> {
            assertThat(view.detail()).isEqualTo("12 révisions");
            assertThat(view.read()).isFalse();
            assertThat(view.createdAt()).isAfter(before);
        });
        readAll();
        notifications.refresh(notice("a", false, "Fait", "Rien de nouveau."));
        assertThat(notifications.list(owner)).singleElement().satisfies(view -> {
            assertThat(view.detail()).isEqualTo("Rien de nouveau.");
            assertThat(view.read()).isTrue();
        });
    }

    @Test
    void disparaitAvecSonCoursEtNeFaitJamaisEchouerLeTravail() {
        Notice about = new Notice(owner, "a", Kind.QUIZ, false, "Prêt", "", "/cours/" + course + "/qcm", course);
        notifications.add(about);
        assertThat(notifications.list(owner)).singleElement().extracting(Notifications.View::courseTitle).isEqualTo("Graphes");
        jdbc.update("delete from course");
        assertThat(notifications.list(owner)).isEmpty();
        notifications.add(about);
        assertThat(notifications.list(owner)).isEmpty();
    }

    @Test
    void separeLesComptesEtOublieLesAnciennes() {
        notifications.add(notice("a", false, "Vieille", ""));
        assertThat(notifications.list(stranger)).isEmpty();
        notifications.clear(stranger, notifications.list(owner).getFirst().createdAt());
        assertThat(notifications.list(owner)).hasSize(1);
        jdbc.update("update notification set created_at = now() - interval '31 days'");
        notifications.add(notice("b", false, "Neuve", ""));
        assertThat(notifications.list(owner)).extracting(Notifications.View::title).containsExactly("Neuve");
    }
}
