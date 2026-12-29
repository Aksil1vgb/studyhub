package fr.studyhub.telephone;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Cours copiés de l'ordinateur, lus dans une sauvegarde ZIP de StudyHub.
 * Une copie incomplète ne remplace jamais la précédente. N'utilise rien d'Android, pour être testé sur un ordinateur.
 */
final class CourseCopy {

    /** Refus à afficher tel quel. */
    static final class Refused extends IOException {
        Refused(String message) {
            super(message);
        }
    }

    interface Progress {
        void at(int percent);
    }

    /** Format décrit dans `Manifest.java` du serveur. Les tables ajoutées par une version plus récente ne gênent pas. */
    private static final int FORMAT = 1;
    private static final String MANIFEST = "studyhub.json";
    private static final String UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
    private static final Pattern TABLE = Pattern.compile("donnees/([a-z][a-z0-9_]*)\\.jsonl");
    private static final Pattern DATA = Pattern.compile("/donnees/(studyhub\\.json|[a-z][a-z0-9_]*\\.jsonl)");
    private static final Pattern FILE = Pattern.compile("/fichiers/(" + UUID + ")");
    /** Sans elles, l'archive est coupée ou ne vient pas de StudyHub. */
    private static final String[] NEEDED = {"subject", "course", "document", "document_version", "flashcard", "quiz_question", "exam_item"};
    private static final String INCOMPLETE = "Cette sauvegarde est incomplète ou abîmée. Copie-la à nouveau depuis l’ordinateur.";
    /** Place à laisser libre sur le téléphone. */
    private static final long MARGIN = 100L << 20;

    private final File current;
    private final File next;
    private final File old;

    CourseCopy(File directory) {
        current = new File(directory, "cours");
        next = new File(directory, "cours.nouveau");
        old = new File(directory, "cours.ancien");
    }

    /** Remet de l'ordre si l'application a été arrêtée pendant un import. À appeler au démarrage. */
    void recover() {
        if (!current.exists() && old.exists()) {
            old.renameTo(current);
        }
        delete(old);
        delete(next);
    }

    /** Fichier à servir pour cette adresse, ou nul s'il n'existe pas. */
    File find(String path) {
        Matcher data = DATA.matcher(path);
        Matcher file = FILE.matcher(path);
        File found = null;
        if (data.matches()) {
            found = new File(current, "donnees/" + data.group(1));
        } else if (file.matches()) {
            found = new File(current, "fichiers/" + file.group(1));
        }
        return found != null && found.isFile() ? found : null;
    }

    /** @param size taille de l'archive, ou 0 si elle est inconnue */
    void replace(InputStream archive, long size, Progress progress) throws IOException {
        delete(next);
        try {
            read(archive, size, progress);
            delete(old);
            if (current.exists() && !current.renameTo(old)) {
                throw new IOException("Copie précédente impossible à déplacer");
            }
            if (!next.renameTo(current)) {
                old.renameTo(current);
                throw new IOException("Nouvelle copie impossible à mettre en place");
            }
            delete(old);
        } finally {
            delete(next);
        }
    }

    private void read(InputStream archive, long size, Progress progress) throws IOException {
        File data = directory("donnees");
        File files = directory("fichiers");
        if (size > next.getUsableSpace() - MARGIN) {
            throw noSpace();
        }
        Set<String> tables = new HashSet<>();
        Map<String, String> digests = new HashMap<>();
        Map<String, String> versions = null;
        Counted counted = new Counted(archive, size, progress);
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(counted, 1 << 16), StandardCharsets.UTF_8)) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                String name = entry.getName();
                Matcher table = TABLE.matcher(name);
                if (versions == null) {
                    // Le serveur l'écrit toujours en premier.
                    if (!name.equals(MANIFEST)) {
                        throw notBackup();
                    }
                    File manifest = new File(data, MANIFEST);
                    write(zip, manifest);
                    versions = versions(manifest);
                } else if (table.matches()) {
                    write(zip, new File(data, table.group(1) + ".jsonl"));
                    tables.add(table.group(1));
                } else if (versions.containsKey(name)) {
                    String version = versions.get(name);
                    digests.put(version, write(zip, new File(files, version)));
                }
            }
        } catch (ZipException e) {
            throw new Refused(versions == null ? notBackup().getMessage() : INCOMPLETE);
        } catch (java.io.EOFException e) {
            throw new Refused(INCOMPLETE);
        }
        if (versions == null) {
            throw notBackup();
        }
        for (String table : NEEDED) {
            if (!tables.contains(table)) {
                throw new Refused(INCOMPLETE);
            }
        }
        if (!digests.keySet().containsAll(versions.values())) {
            throw new Refused(INCOMPLETE);
        }
        keepLatest(new File(data, "document_version.jsonl"), files, digests);
        progress.at(100);
    }

    /** Vérifie chaque fichier, puis le nomme d'après son document. Les versions précédentes ne servent pas ici. */
    private static void keepLatest(File rows, File files, Map<String, String> digests) throws IOException {
        Map<String, JSONObject> latest = new HashMap<>();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(new FileInputStream(rows), StandardCharsets.UTF_8))) {
            for (String line = reader.readLine(); line != null; line = reader.readLine()) {
                if (line.isEmpty()) {
                    continue;
                }
                JSONObject version = new JSONObject(line);
                String digest = digests.get(version.getString("id"));
                if (digest == null) {
                    continue;
                }
                if (!digest.equals(version.getString("sha256").trim())) {
                    throw new Refused(INCOMPLETE);
                }
                JSONObject known = latest.get(version.getString("document_id"));
                if (known == null || known.getInt("number") < version.getInt("number")) {
                    latest.put(version.getString("document_id"), version);
                }
            }
            for (Map.Entry<String, JSONObject> kept : latest.entrySet()) {
                if (!kept.getKey().matches(UUID)) {
                    throw new Refused(INCOMPLETE);
                }
                String version = kept.getValue().getString("id");
                if (!new File(files, version).renameTo(new File(files, kept.getKey()))) {
                    throw new IOException("Document impossible à nommer");
                }
                digests.remove(version);
            }
        } catch (JSONException e) {
            throw new Refused(INCOMPLETE);
        }
        for (String version : digests.keySet()) {
            new File(files, version).delete();
        }
    }

    /** Identifiant de version de chaque fichier de l'archive. */
    private static Map<String, String> versions(File manifest) throws IOException {
        try {
            JSONObject json = new JSONObject(text(manifest));
            if (json.getInt("format") > FORMAT) {
                throw new Refused("Cette sauvegarde vient d’une version plus récente de StudyHub. Mets d’abord à jour l’application du téléphone.");
            }
            JSONObject files = json.getJSONObject("files");
            Map<String, String> versions = new HashMap<>();
            for (Iterator<String> ids = files.keys(); ids.hasNext();) {
                String id = ids.next();
                // Il devient un nom de fichier.
                if (!id.matches(UUID)) {
                    throw notBackup();
                }
                versions.put(files.getString(id), id);
            }
            return versions;
        } catch (JSONException e) {
            throw notBackup();
        }
    }

    /** Retourne l'empreinte SHA-256 de ce qui est écrit. */
    private static String write(InputStream in, File target) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        byte[] buffer = new byte[1 << 16];
        long untilCheck = 0;
        try (OutputStream out = new BufferedOutputStream(new FileOutputStream(target), 1 << 16)) {
            for (int read = in.read(buffer); read != -1; read = in.read(buffer)) {
                // Une archive peut annoncer moins que ce qu'elle contient.
                if (untilCheck <= 0) {
                    if (target.getUsableSpace() < MARGIN) {
                        throw noSpace();
                    }
                    untilCheck = MARGIN / 4;
                }
                untilCheck -= read;
                digest.update(buffer, 0, read);
                out.write(buffer, 0, read);
            }
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) {
            hex.append(Character.forDigit(b >> 4 & 15, 16)).append(Character.forDigit(b & 15, 16));
        }
        return hex.toString();
    }

    private static String text(File file) throws IOException {
        // Quelques dizaines d'octets par document : bien au-delà, ce n'est pas une sauvegarde.
        if (file.length() > 32 << 20) {
            throw notBackup();
        }
        byte[] bytes = new byte[(int) file.length()];
        try (java.io.DataInputStream in = new java.io.DataInputStream(new FileInputStream(file))) {
            in.readFully(bytes);
        }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private File directory(String name) throws IOException {
        File directory = new File(next, name);
        if (!directory.mkdirs()) {
            throw new IOException("Dossier impossible à créer");
        }
        return directory;
    }

    private static void delete(File file) {
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) {
                delete(child);
            }
        }
        file.delete();
    }

    private static Refused notBackup() {
        return new Refused("Ce fichier n’est pas une sauvegarde de StudyHub. Choisis le fichier ZIP téléchargé depuis les paramètres de l’ordinateur.");
    }

    private static Refused noSpace() {
        return new Refused("Il n’y a pas assez de place sur le téléphone pour copier cette sauvegarde.");
    }

    /** Compte ce qui est lu, pour afficher l'avancement. */
    private static final class Counted extends InputStream {
        private final InputStream in;
        private final long size;
        private final Progress progress;
        private long count;
        private int shown = -1;

        Counted(InputStream in, long size, Progress progress) {
            this.in = in;
            this.size = size;
            this.progress = progress;
        }

        @Override
        public int read() throws IOException {
            byte[] one = new byte[1];
            return read(one, 0, 1) == -1 ? -1 : one[0] & 255;
        }

        @Override
        public int read(byte[] bytes, int offset, int length) throws IOException {
            int read = in.read(bytes, offset, length);
            count += Math.max(read, 0);
            int percent = size > 0 ? (int) Math.min(99, count * 100 / size) : 0;
            if (percent != shown) {
                shown = percent;
                progress.at(percent);
            }
            return read;
        }

        @Override
        public void close() throws IOException {
            in.close();
        }
    }
}
