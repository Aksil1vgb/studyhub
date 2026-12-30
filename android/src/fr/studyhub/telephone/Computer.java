package fr.studyhub.telephone;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Locale;
import java.util.Set;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * L'ordinateur associé à ce téléphone, et un échange complet avec lui. L'autre côté est `PhoneSync.java`, dans `backend/`.
 * N'utilise rien d'Android, pour être testé sur un ordinateur.
 */
final class Computer {

    /** Échec à afficher tel quel. */
    static final class Refused extends IOException {
        Refused(String message) {
            super(message);
        }
    }

    /** Un autre appareil du partage a appelé : on attend le bon sans rien dire. */
    static final class Stranger extends IOException {
        Stranger() {
            super("Appareil inconnu");
        }
    }

    interface Progression {
        /** Voir {@link Changes#all}. */
        String all();
    }

    static final class Outcome {
        /** De nouveaux cours sont en place : la page doit être relue. */
        final boolean changed;
        /** Numéro du dernier changement donné à l'ordinateur. */
        final long sent;
        /** Progression refusée, ou nul. */
        final String error;

        Outcome(boolean changed, long sent, String error) {
            this.changed = changed;
            this.sent = sent;
            this.error = error;
        }
    }

    private static final int PROTOCOL = 1;
    private static final int HANDSHAKE_MILLIS = 10_000;
    /** L'ordinateur prépare toutes les données avant de répondre. */
    private static final int READ_MILLIS = 180_000;
    private static final int LARGEST = 1 << 20;

    private final File file;
    private final CourseCopy copy;
    private final Progression progression;
    /** Dissocié pendant un échange : la fin de celui-ci ne doit pas réécrire l'association. */
    private volatile boolean forgotten;

    Computer(File directory, CourseCopy copy, Progression progression) {
        this.file = new File(directory, "ordinateur.json");
        this.copy = copy;
        this.progression = progression;
    }

    // Ces lectures n'attendent pas la fin d'un échange : l'écran en a besoin pendant.

    boolean paired() {
        return load() != null;
    }

    /** Change à chaque association. */
    String token() {
        JSONObject known = load();
        return known == null ? null : known.optString("token");
    }

    /** Instant du dernier échange complet, ou 0. */
    long lastSync() {
        JSONObject known = load();
        return known == null ? 0 : known.optLong("syncedAt");
    }

    void forget() {
        forgotten = true;
        file.delete();
    }

    /** Vrai pour un code complet, avec ou sans tirets, en majuscules ou non. */
    static boolean isCode(String typed) {
        return clean(typed).length() == 16;
    }

    /** @param code tapé par la personne pour associer l'ordinateur, ou nul s'il l'est déjà */
    synchronized Outcome talk(Socket socket, String code, String name, CourseCopy.Progress progress) throws IOException {
        forgotten = false;
        JSONObject known = code == null ? load() : null;
        if (code == null && known == null) {
            throw new Refused("Aucun ordinateur n’est associé.");
        }
        Witness witness = new Witness(known == null ? null : known.optString("certificate"));
        try (SSLSocket secured = secure(socket, witness)) {
            socket.setSoTimeout(HANDSHAKE_MILLIS);
            try {
                secured.startHandshake();
            } catch (IOException e) {
                throw new Stranger();
            }
            socket.setSoTimeout(READ_MILLIS);
            return exchange(new DataInputStream(new BufferedInputStream(secured.getInputStream(), 1 << 16)),
                    new DataOutputStream(new BufferedOutputStream(secured.getOutputStream(), 1 << 16)),
                    known, code == null ? null : clean(code), name, witness.seen, progress);
        } catch (JSONException e) {
            throw new IOException("Réponse de l’ordinateur illisible", e);
        }
    }

    private Outcome exchange(DataInputStream in, DataOutputStream out, JSONObject known, String code, String name,
            String certificate, CourseCopy.Progress progress) throws IOException, JSONException {
        String changes = progression.all();
        JSONObject mine = new JSONObject(changes);
        String device = mine.getString("device");
        JSONObject hello = new JSONObject().put("protocol", PROTOCOL).put("device", device);
        String nonce = null;
        if (code == null) {
            hello.put("token", known.getString("token"));
        } else {
            nonce = random();
            hello.put("name", name).put("nonce", nonce).put("proof", sign(code, "telephone", certificate, nonce, device));
        }
        write(out, hello.toString());
        JSONObject welcome = new JSONObject(read(in));
        refuse(welcome);
        if (code != null) {
            // L'ordinateur prouve à son tour qu'il a affiché ce code, avec le certificat vu ici.
            String token = welcome.optString("token");
            byte[] expected = sign(code, "ordinateur", certificate, nonce, token).getBytes(StandardCharsets.UTF_8);
            if (token.isEmpty() || !MessageDigest.isEqual(expected, welcome.optString("proof").getBytes(StandardCharsets.UTF_8))) {
                throw new Refused("L’appareil qui a répondu n’est pas ton ordinateur. Rien ne lui a été envoyé.");
            }
            known = new JSONObject().put("certificate", certificate).put("token", token);
            store(known);
        }

        write(out, changes);
        JSONObject received = new JSONObject(read(in));
        String error = received.isNull("error") ? null : received.getString("error");

        String digest = copy.digest();
        JSONArray have = new JSONArray();
        Set<String> versions = copy.versions();
        for (String version : versions) {
            have.put(version);
        }
        write(out, new JSONObject().put("digest", digest == null ? JSONObject.NULL : digest).put("have", have).toString());
        JSONObject courses = new JSONObject(read(in));
        refuse(courses);
        long size = courses.getLong("size");
        if (size > 0) {
            Chunks archive = new Chunks(in);
            copy.replace(archive, size, courses.getString("digest"), progress);
            archive.skipRest();
        }
        write(out, "{}");
        store(known.put("syncedAt", System.currentTimeMillis()));
        return new Outcome(size > 0, error == null ? mine.getLong("last") : 0, error);
    }

    private static void refuse(JSONObject answer) throws JSONException, Refused {
        if (!answer.isNull("error")) {
            throw new Refused(answer.getString("error"));
        }
    }

    // Chiffrement

    /** L'ordinateur a appelé, mais c'est lui qui présente un certificat : ici, on joue le rôle du client. */
    private static SSLSocket secure(Socket socket, Witness witness) throws IOException {
        try {
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, new TrustManager[] {witness}, null);
            SSLSocket secured = (SSLSocket) context.getSocketFactory().createSocket(socket, "studyhub", socket.getPort(), true);
            secured.setUseClientMode(true);
            return secured;
        } catch (GeneralSecurityException e) {
            throw new IOException("Chiffrement impossible", e);
        }
    }

    /**
     * Compare le certificat à celui de l'association. Aucune autorité ne connaît cet ordinateur : son empreinte suffit.
     * Pendant l'association, elle est seulement notée : la preuve par le code vient juste après, avant tout envoi.
     */
    private static final class Witness implements X509TrustManager {
        private final String expected;
        private String seen;

        Witness(String expected) {
            this.expected = expected;
        }

        @Override
        public void checkServerTrusted(X509Certificate[] chain, String type) throws CertificateException {
            try {
                seen = hex(MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded()));
            } catch (GeneralSecurityException e) {
                throw new CertificateException(e);
            }
            if (expected != null && !expected.equals(seen)) {
                throw new CertificateException("Ce n’est pas l’ordinateur associé");
            }
        }

        @Override
        public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException {
            throw new CertificateException("Inattendu");
        }

        @Override
        public X509Certificate[] getAcceptedIssuers() {
            return new X509Certificate[0];
        }
    }

    /** Même calcul dans `PhonePairing.java`, côté ordinateur. */
    static String sign(String code, String... parts) {
        StringBuilder text = new StringBuilder();
        for (String part : parts) {
            text.append(text.length() == 0 ? "" : "\n").append(part);
        }
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(code.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return hex(mac.doFinal(text.toString().getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Les lettres absentes des codes sont lues comme les chiffres auxquels elles ressemblent. */
    private static String clean(String typed) {
        return typed.toUpperCase(Locale.ROOT).replace('O', '0').replace('I', '1').replace('L', '1').replaceAll("[^0-9A-Z]", "");
    }

    private static String random() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return hex(bytes);
    }

    private static String hex(byte[] bytes) {
        StringBuilder hex = new StringBuilder();
        for (byte b : bytes) {
            hex.append(Character.forDigit(b >> 4 & 15, 16)).append(Character.forDigit(b & 15, 16));
        }
        return hex.toString();
    }

    // Messages : longueur sur quatre octets, puis JSON

    private static void write(DataOutputStream out, String message) throws IOException {
        byte[] bytes = message.getBytes(StandardCharsets.UTF_8);
        out.writeInt(bytes.length);
        out.write(bytes);
        out.flush();
    }

    private static String read(DataInputStream in) throws IOException {
        int length = in.readInt();
        if (length < 0 || length > LARGEST) {
            throw new IOException("Message trop long");
        }
        byte[] bytes = new byte[length];
        in.readFully(bytes);
        return new String(bytes, StandardCharsets.UTF_8);
    }

    /** Une archive reçue par morceaux, chacun précédé de sa longueur. Un morceau vide termine. */
    private static final class Chunks extends InputStream {
        private final DataInputStream in;
        private int left;
        private boolean ended;

        Chunks(DataInputStream in) {
            this.in = in;
        }

        @Override
        public int read() throws IOException {
            byte[] one = new byte[1];
            return read(one, 0, 1) == -1 ? -1 : one[0] & 255;
        }

        @Override
        public int read(byte[] bytes, int offset, int length) throws IOException {
            if (left == 0 && !ended) {
                left = in.readInt();
                ended = left <= 0;
            }
            if (ended) {
                return -1;
            }
            int read = in.read(bytes, offset, Math.min(length, left));
            if (read == -1) {
                throw new EOFException("Partage coupé");
            }
            left -= read;
            return read;
        }

        /** Le lecteur de ZIP s'arrête avant la fin de l'archive. */
        void skipRest() throws IOException {
            byte[] buffer = new byte[1 << 13];
            while (read(buffer, 0, buffer.length) != -1) {
                // Rien à garder.
            }
        }
    }

    // Ordinateur associé

    private JSONObject load() {
        if (!file.isFile()) {
            return null;
        }
        byte[] bytes = new byte[(int) file.length()];
        try (DataInputStream in = new DataInputStream(new FileInputStream(file))) {
            in.readFully(bytes);
            JSONObject known = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
            return known.has("token") && known.has("certificate") ? known : null;
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    private void store(JSONObject known) throws IOException {
        if (forgotten) {
            return;
        }
        File partial = new File(file.getPath() + ".nouveau");
        try (FileOutputStream out = new FileOutputStream(partial)) {
            out.write(known.toString().getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        if (!partial.renameTo(file)) {
            throw new IOException("Association impossible à enregistrer");
        }
    }
}
