package fr.studyhub.backup;

import java.io.IOException;
import java.io.InputStream;
import java.net.Socket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;

import fr.studyhub.document.FileStorage;

import org.springframework.stereotype.Component;

/**
 * Identité de cet ordinateur auprès des téléphones : une clé et son certificat, créés à la première association.
 * Le téléphone retient l'empreinte du certificat et refuse tout autre ordinateur.
 */
@Component
class PhoneCertificate {

    private static final String ALIAS = "studyhub";
    /** Ne protège rien : la clé est à côté des documents, dans un volume lisible par StudyHub seulement. */
    private static final char[] PASSWORD = "studyhub".toCharArray();

    private final Path file;
    private SSLContext context;
    private String fingerprint;

    PhoneCertificate(FileStorage storage) throws IOException {
        this.file = storage.folder("telephone").resolve("ordinateur.p12");
    }

    /** SHA-256 du certificat, en hexadécimal. */
    String fingerprint() throws IOException {
        load();
        return fingerprint;
    }

    /** L'ordinateur a ouvert la connexion, mais c'est lui qui présente un certificat. */
    SSLSocket secure(Socket socket) throws IOException {
        load();
        SSLSocket secured = (SSLSocket) context.getSocketFactory()
                .createSocket(socket, socket.getInetAddress().getHostAddress(), socket.getPort(), true);
        secured.setUseClientMode(false);
        secured.setEnabledProtocols(new String[] {"TLSv1.3", "TLSv1.2"});
        return secured;
    }

    private synchronized void load() throws IOException {
        if (context != null) {
            return;
        }
        if (!Files.exists(file)) {
            create();
        }
        try (InputStream in = Files.newInputStream(file)) {
            KeyStore store = KeyStore.getInstance("PKCS12");
            store.load(in, PASSWORD);
            KeyManagerFactory keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            keys.init(store, PASSWORD);
            SSLContext loaded = SSLContext.getInstance("TLS");
            loaded.init(keys.getKeyManagers(), null, null);
            fingerprint = HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(store.getCertificate(ALIAS).getEncoded()));
            context = loaded;
        } catch (GeneralSecurityException e) {
            throw new IOException("Certificat du téléphone illisible", e);
        }
    }

    /** Java ne sait pas créer un certificat sans outil : {@code keytool} est livré avec lui. */
    private void create() throws IOException {
        Path partial = file.resolveSibling("ordinateur.nouveau.p12");
        Files.deleteIfExists(partial);
        Process process = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "keytool").toString(),
                "-genkeypair", "-alias", ALIAS, "-keyalg", "EC", "-groupname", "secp256r1", "-dname", "CN=StudyHub",
                "-validity", "36500", "-storetype", "PKCS12", "-keystore", partial.toString(),
                "-storepass", new String(PASSWORD)).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
        try {
            if (!process.waitFor(30, TimeUnit.SECONDS) || process.exitValue() != 0) {
                process.destroyForcibly();
                throw new IOException("Certificat du téléphone impossible à créer");
            }
        } catch (InterruptedException e) {
            process.destroyForcibly();
            Thread.currentThread().interrupt();
            throw new IOException("Création du certificat interrompue", e);
        }
        Files.move(partial, file, StandardCopyOption.ATOMIC_MOVE);
    }
}
