package fr.studyhub.backup;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.HexFormat;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.zip.ZipInputStream;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** L'échange avec un téléphone, joué ici par le test. Les vraies classes d'Android sont essayées dans {@code e2e/telephone/}. */
@SpringBootTest(properties = {"STUDYHUB_DB_PASSWORD=inutilise", "studyhub.analysis.automatic=false", "studyhub.search.automatic=false",
        "studyhub.files.directory=target/test-partage"})
@Testcontainers
class PhoneSyncTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:1.0.0-pg18").asCompatibleSubstituteFor("postgres"));

    private static final String NONCE = "0".repeat(64);
    private static final String NETWORK = "Partage de l'étudiant";

    @Autowired
    private PhoneSync sync;
    @Autowired
    private PhonePairing pairing;
    @Autowired
    private PhoneCertificate certificate;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private JsonMapper json;

    private final UUID owner = UUID.randomUUID();
    private final UUID device = UUID.randomUUID();
    private final UUID course = UUID.randomUUID();

    @BeforeEach
    void preparer() {
        pairing.close();
        jdbc.update("delete from app_user");
        jdbc.update("insert into app_user values (?, 'etudiant', 'x', now())", owner);
        UUID subject = UUID.randomUUID();
        jdbc.update("insert into subject values (?, ?, 'Matière', '', 'bleu', 'book', 0, null, now(), now())", subject, owner);
        jdbc.update("insert into course values (?, ?, ?, null, 'Cours', '', 0, now(), now())", course, owner, subject);
    }

    // --- Association

    @Test
    void associeAvecLeCodePuisSynchronise() throws Exception {
        String code = pairing.open(owner).value();
        Answers first = talk(hello(code), 60, null);
        String token = first.welcome.path("token").asString();
        assertThat(first.welcome.path("proof").asString())
                .isEqualTo(PhonePairing.sign(code, "ordinateur", certificate.fingerprint(), NONCE, token));
        assertThat(first.received.path("added").path("seconds").asInt()).isEqualTo(60);
        assertThat(first.entries).contains("studyhub.json", "donnees/course.jsonl").doesNotContain("donnees/ai_call.jsonl");
        assertThat(pairing.phones(owner)).singleElement().satisfies(phone -> {
            assertThat(phone.network()).isEqualTo(NETWORK);
            assertThat(phone.lastSyncAt()).isNotNull();
        });
        // Le jeton n'est gardé que sous forme d'empreinte.
        assertThat(jdbc.queryForObject("select token_hash from phone_pairing", String.class)).isNotEqualTo(token);

        assertThat(notification()).containsEntry("title", "Synchronisation faite avec le téléphone")
                .containsEntry("detail", "1 min d'étude, cours mis à jour sur le téléphone.").containsEntry("read_at", null);
        jdbc.update("update notification set read_at = now()");

        // Rien de nouveau : rien n'est renvoyé, et le temps n'est pas compté deux fois.
        Answers second = talk(hello(null).formatted(token), 60, first.courses.path("digest").asString());
        assertThat(second.received.path("added").path("known").asBoolean()).isTrue();
        assertThat(second.courses.path("size").asLong()).isZero();
        assertThat(jdbc.queryForObject("select seconds from study_time", Integer.class)).isEqualTo(60);

        // L'heure change, sans rien signaler.
        assertThat(notification()).containsEntry("detail", "Rien de nouveau.").doesNotContainEntry("read_at", null);

        // Une donnée change ici : les cours repartent.
        jdbc.update("update course set title = 'Autre titre'");
        assertThat(talk(hello(null).formatted(token), 60, first.courses.path("digest").asString()).entries).isNotEmpty();
    }

    @Test
    void refuseUnMauvaisCodeEtLAnnuleApresCinqErreurs() throws Exception {
        String code = pairing.open(owner).value();
        for (int i = 0; i < 5; i++) {
            assertThat(pairing.waiting()).isTrue();
            Answers answers = talk(hello("0".repeat(16)), 60, null);
            assertThat(answers.welcome.path("error").asString()).contains("Ce code n'est pas le bon");
        }
        assertThat(pairing.waiting()).isFalse();
        assertThat(talk(hello(code), 60, null).welcome.path("error").asString()).contains("plus valable");
        assertThat(jdbc.queryForObject("select count(*) from study_time", Integer.class)).isZero();
    }

    /** Un appareil placé entre les deux montre son propre certificat : la preuve du téléphone porte alors sur celui-là. */
    @Test
    void refuseUnePreuveFaiteAvecUnAutreCertificat() {
        String code = pairing.open(owner).value();
        String proof = PhonePairing.sign(code, "telephone", "f".repeat(64), NONCE, device.toString());
        assertThat(pairing.accept(device, "T", NETWORK, NONCE, proof, "a".repeat(64))).isEmpty();
    }

    @Test
    void unCodeNeSertQuUneFois() throws Exception {
        String code = pairing.open(owner).value();
        talk(hello(code), 0, null);
        assertThat(talk(hello(code), 60, null).welcome.path("error").isNull()).isFalse();
    }

    @Test
    void refuseUnTelephoneInconnuOuDissocie() throws Exception {
        assertThat(talk(hello(null).formatted("faux"), 60, null).welcome.path("error").asString()).contains("plus associé");
        String token = talk(hello(pairing.open(owner).value()), 0, null).welcome.path("token").asString();
        pairing.remove(owner, device);
        Answers after = talk(hello(null).formatted(token), 60, null);
        assertThat(after.welcome.path("error").asString()).contains("plus associé");
        assertThat(after.received).isNull();
    }

    // --- Réseaux

    @Test
    void nAppelleQueLePartageDuTelephoneAssocie(@TempDir Path folder) throws Exception {
        talk(hello(pairing.open(owner).value()), 0, null);
        Path file = folder.resolve("reseau.txt");
        PhoneSync calls = mock(PhoneSync.class);
        PhoneCaller caller = new PhoneCaller(new PhoneNetwork(file), pairing, calls, 8490);
        caller.turn();
        Files.writeString(file, "\uFEFF192.168.1.1|Wi-Fi de la maison\r\n10.0.0.1|Université\r\n");
        caller.turn();
        verify(calls, never()).call(any(), anyInt(), any());
        Files.writeString(file, "192.168.1.1|Wi-Fi de la maison\r\n192.168.43.1|" + NETWORK + "\r\n");
        caller.turn();
        verify(calls).call(InetAddress.getByName("192.168.43.1"), 8490, NETWORK);
    }

    @Test
    void neLitQueDesAdressesPrivees(@TempDir Path folder) throws Exception {
        Path file = folder.resolve("reseau.txt");
        Files.writeString(file, "8.8.8.8|a\nexemple.fr|b\n127.0.0.1|c\n192.168.1.1\n192.168.1.1|\n999.1.1.1|d\n172.20.10.1|iPhone | de A\n");
        assertThat(new PhoneNetwork(file).places()).singleElement().extracting(PhoneNetwork.Place::name).isEqualTo("iPhone | de A");
    }

    // --- Le téléphone

    private java.util.Map<String, Object> notification() {
        return jdbc.queryForMap("select title, detail, read_at from notification");
    }

    private record Answers(JsonNode welcome, JsonNode received, JsonNode courses, Set<String> entries) {
    }

    private String hello(String code) throws Exception {
        String start = "{\"protocol\":1,\"device\":\"%s\",".formatted(device);
        return code == null ? start + "\"token\":\"%s\"}"
                : start + "\"name\":\"Téléphone\",\"nonce\":\"%s\",\"proof\":\"%s\"}".formatted(NONCE,
                        PhonePairing.sign(code, "telephone", certificate.fingerprint(), NONCE, device.toString()));
    }

    private Answers talk(String hello, int seconds, String digest) throws Exception {
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            CompletableFuture<Answers> phone = CompletableFuture.supplyAsync(() -> {
                try (Socket socket = server.accept()) {
                    return answer(socket, hello, seconds, digest);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            assertThat(sync.call(server.getInetAddress(), server.getLocalPort(), NETWORK)).isTrue();
            return phone.get();
        }
    }

    private Answers answer(Socket socket, String hello, int seconds, String digest) throws Exception {
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[] {new Witness()}, null);
        SSLSocket secured = (SSLSocket) context.getSocketFactory().createSocket(socket, "studyhub", socket.getPort(), true);
        secured.setUseClientMode(true);
        DataInputStream in = new DataInputStream(secured.getInputStream());
        DataOutputStream out = new DataOutputStream(secured.getOutputStream());
        write(out, hello);
        JsonNode welcome = read(in);
        if (!welcome.path("error").isNull()) {
            return new Answers(welcome, null, null, null);
        }
        write(out, """
                {"format":1,"device":"%s","last":%d,"changes":[%s]}""".formatted(device, seconds == 0 ? 0 : 1, seconds == 0 ? "" : """
                {"number":1,"table":"study_time","key":"k","row":{"course_id":"%s","day":"2026-12-29","seconds":%d}}"""
                .formatted(course, seconds)));
        JsonNode received = read(in);
        write(out, "{\"digest\":%s,\"have\":[]}".formatted(digest == null ? "null" : "\"" + digest + "\""));
        JsonNode courses = read(in);
        ByteArrayOutputStream archive = new ByteArrayOutputStream();
        if (courses.path("size").asLong() > 0) {
            for (int length = in.readInt(); length > 0; length = in.readInt()) {
                archive.write(in.readNBytes(length));
            }
            assertThat(archive.size()).isEqualTo(courses.path("size").asInt());
        }
        write(out, "{}");
        // L'ordinateur ferme après avoir noté la synchronisation.
        assertThat(in.read()).isEqualTo(-1);
        Set<String> entries = new TreeSet<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(archive.toByteArray()))) {
            for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                entries.add(entry.getName());
            }
        }
        return new Answers(welcome, received, courses, entries);
    }

    private JsonNode read(DataInputStream in) throws Exception {
        return json.readTree(new String(in.readNBytes(in.readInt()), StandardCharsets.UTF_8));
    }

    private static void write(DataOutputStream out, String message) throws Exception {
        byte[] bytes = message.getBytes(StandardCharsets.UTF_8);
        out.writeInt(bytes.length);
        out.write(bytes);
        out.flush();
    }

    /** Le certificat vu est bien celui dont l'ordinateur donne l'empreinte. */
    private final class Witness implements X509TrustManager {
        @Override
        public void checkServerTrusted(X509Certificate[] chain, String type) {
            try {
                assertThat(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded())))
                        .isEqualTo(certificate.fingerprint());
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }

        @Override
        public void checkClientTrusted(X509Certificate[] chain, String type) {
        }

        @Override
        public X509Certificate[] getAcceptedIssuers() {
            return new X509Certificate[0];
        }
    }
}
