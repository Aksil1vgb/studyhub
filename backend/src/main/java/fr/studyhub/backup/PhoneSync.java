package fr.studyhub.backup;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import javax.net.ssl.SSLSocket;

import fr.studyhub.notification.Notice;
import fr.studyhub.notification.Notifications;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.UnusableFileException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * Un échange complet avec un téléphone : il se présente, donne ses changements, puis reçoit les cours.
 * Chaque message est sa longueur sur quatre octets, puis du JSON. L'autre côté est {@code Computer.java}, dans {@code android/}.
 */
@Component
class PhoneSync {

    /** {@code token} si le téléphone est déjà associé, sinon {@code nonce} et {@code proof}. */
    record Hello(int protocol, UUID device, String name, String token, String nonce, String proof) {
    }

    record Welcome(String error, String token, String proof) {
    }

    /** @param error progression refusée, à afficher telle quelle. Les cours sont envoyés quand même */
    record Received(String error, PhoneImporter.Result added) {
    }

    record Wanted(String digest, Set<UUID> have) {
    }

    /** {@code size} vaut 0 si le téléphone a déjà tout. L'archive suit, par morceaux précédés de leur longueur, puis 0. */
    record Courses(String error, String digest, long size) {
    }

    private static final Logger log = LoggerFactory.getLogger(PhoneSync.class);
    static final int PROTOCOL = 1;
    private static final int CONNECT_MILLIS = 2_000;
    /** Le téléphone répond en quelques secondes, sauf quand il range beaucoup de documents. */
    private static final int READ_MILLIS = 60_000;
    private static final int SMALL = 4_096;
    private static final int LARGE = 64 << 20;

    private final PhonePairing pairing;
    private final PhoneCertificate certificate;
    private final PhoneImporter importer;
    private final BackupService backups;
    private final Notifications notifications;
    private final JsonMapper json;

    PhoneSync(PhonePairing pairing, PhoneCertificate certificate, PhoneImporter importer, BackupService backups,
            Notifications notifications, JsonMapper json) {
        this.pairing = pairing;
        this.certificate = certificate;
        this.importer = importer;
        this.backups = backups;
        this.notifications = notifications;
        this.json = json;
    }

    /** Faux si aucun téléphone n'attend à cette adresse. */
    boolean call(InetAddress address, int port, String network) throws IOException {
        try (Socket socket = new Socket()) {
            try {
                socket.connect(new InetSocketAddress(address, port), CONNECT_MILLIS);
            } catch (IOException e) {
                return false;
            }
            socket.setSoTimeout(READ_MILLIS);
            try (SSLSocket secured = certificate.secure(socket)) {
                secured.startHandshake();
                exchange(new DataInputStream(new BufferedInputStream(secured.getInputStream())),
                        new DataOutputStream(new BufferedOutputStream(secured.getOutputStream(), 1 << 16)), network);
            }
        } catch (JacksonException e) {
            throw new IOException("Message du téléphone illisible", e);
        }
        return true;
    }

    private void exchange(DataInputStream in, DataOutputStream out, String network) throws IOException {
        Hello hello = read(in, SMALL, Hello.class);
        if (hello.protocol() != PROTOCOL || hello.device() == null) {
            write(out, new Welcome("Cette application n'a pas la même version que StudyHub sur l'ordinateur. Mets les deux à jour.", null, null));
            return;
        }
        Optional<UUID> owner;
        Welcome welcome = new Welcome(null, null, null);
        if (hello.token() != null) {
            owner = pairing.owner(hello.device(), hello.token());
        } else {
            var accepted = pairing.accept(hello.device(), hello.name(), network, hello.nonce(), hello.proof(), certificate.fingerprint());
            owner = accepted.map(PhonePairing.Accepted::owner);
            welcome = accepted.map(a -> new Welcome(null, a.token(), a.proof())).orElse(welcome);
        }
        if (owner.isEmpty()) {
            write(out, new Welcome(hello.token() != null
                    ? "Ce téléphone n'est plus associé à cet ordinateur. Dissocie-le ici, puis associe-le à nouveau."
                    : "Ce code n'est pas le bon, ou il n'est plus valable. Affiche un nouveau code sur l'ordinateur.", null, null));
            return;
        }
        write(out, welcome);
        Received received = receive(owner.get(), hello.device(), read(in, LARGE, PhoneFile.class));
        write(out, received);
        Courses sent = send(owner.get(), read(in, LARGE, Wanted.class), out);
        // Le téléphone confirme que tout est rangé.
        read(in, SMALL, Object.class);
        pairing.synced(owner.get(), hello.device());
        announce(owner.get(), hello.device(), received, sent);
    }

    /** Le téléphone revient toutes les cinq minutes : un échange qui n'apporte rien change seulement l'heure. */
    private void announce(UUID owner, UUID device, Received received, Courses sent) {
        String problem = Stream.of(received.error(), sent.error()).filter(Objects::nonNull).collect(Collectors.joining(" "));
        List<String> news = new ArrayList<>();
        if (received.added() != null) {
            news.addAll(received.added().news());
        }
        if (sent.size() > 0) {
            news.add("cours mis à jour sur le téléphone");
        }
        Notice notice = new Notice(owner, "SYNC:" + device, Notice.Kind.SYNC, !problem.isEmpty(),
                problem.isEmpty() ? "Synchronisation faite avec le téléphone" : "Synchronisation incomplète avec le téléphone",
                !problem.isEmpty() ? problem : news.isEmpty() ? "Rien de nouveau." : sentence(news), "/parametres", null);
        if (problem.isEmpty() && news.isEmpty()) {
            notifications.refresh(notice);
        } else {
            notifications.add(notice);
        }
    }

    private static String sentence(List<String> parts) {
        String text = String.join(", ", parts);
        return text.substring(0, 1).toUpperCase() + text.substring(1) + ".";
    }

    private Received receive(UUID owner, UUID device, PhoneFile file) {
        if (!device.equals(file.device())) {
            return new Received("Cette progression vient d'un autre téléphone.", null);
        }
        try {
            return new Received(null, importer.add(owner, file));
        } catch (InvalidRequestException | UnusableFileException e) {
            return new Received(e.getMessage(), null);
        } catch (RuntimeException e) {
            log.error("Progression du téléphone refusée", e);
            return new Received("L'ordinateur n'a pas pu ajouter ta progression. Elle reste sur le téléphone.", null);
        }
    }

    private Courses send(UUID owner, Wanted wanted, DataOutputStream out) throws IOException {
        Optional<BackupService.PhoneCopy> copy;
        try {
            copy = backups.forPhone(owner, wanted.have() == null ? Set.of() : wanted.have(), wanted.digest());
        } catch (InvalidRequestException e) {
            return courses(out, new Courses(e.getMessage(), null, 0));
        }
        if (copy.isEmpty()) {
            return courses(out, new Courses(null, wanted.digest(), 0));
        }
        try (InputStream file = Files.newInputStream(copy.get().file())) {
            Courses courses = courses(out, new Courses(null, copy.get().digest(), Files.size(copy.get().file())));
            byte[] buffer = new byte[1 << 16];
            for (int read = file.read(buffer); read != -1; read = file.read(buffer)) {
                out.writeInt(read);
                out.write(buffer, 0, read);
            }
            out.writeInt(0);
            out.flush();
            return courses;
        } finally {
            Files.deleteIfExists(copy.get().file());
        }
    }

    private Courses courses(DataOutputStream out, Courses courses) throws IOException {
        write(out, courses);
        return courses;
    }

    private <T> T read(DataInputStream in, int limit, Class<T> type) throws IOException {
        int length = in.readInt();
        if (length < 0 || length > limit) {
            throw new IOException("Message trop long");
        }
        byte[] bytes = in.readNBytes(length);
        T value = bytes.length < length ? null : json.readValue(new String(bytes, StandardCharsets.UTF_8), type);
        if (value == null) {
            throw new IOException("Message incomplet");
        }
        return value;
    }

    private void write(DataOutputStream out, Object message) throws IOException {
        byte[] bytes = json.writeValueAsBytes(message);
        out.writeInt(bytes.length);
        out.write(bytes);
        out.flush();
    }
}
