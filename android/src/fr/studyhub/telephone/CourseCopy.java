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
import java.util.Collection;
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
 * Cours copiés de l'ordinateur, lus dans une sauvegarde ZIP de StudyHub ou dans ce qu'il envoie par le partage de connexion.
 * Une copie incomplète ne remplace jamais la précédente. Les documents, qui ne changent jamais, sont rangés à part :
 * un envoi peut laisser de côté ceux qui sont déjà là. N'utilise rien d'Android, pour être testé sur un ordinateur.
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

    private static final String DIGEST = "empreinte";

    /** Données, et pour chaque document le numéro de sa version (`versions/`). */
    private final File current;
    private final File next;
    private final File old;
    /** Contenu de chaque version. */
    private final File documents;

    CourseCopy(File directory) {
        current = new File(directory, "cours");
        next = new File(directory, "cours.nouveau");
        old = new File(directory, "cours.ancien");
        documents = new File(directory, "documents");
    }

    /** Remet de l'ordre si l'application a été arrêtée pendant une copie. À appeler au démarrage. */
    synchronized void recover() {
        if (!current.exists() && old.exists()) {
            old.renameTo(current);
        }
        delete(old);
        delete(next);
        try {
            modernize();
        } catch (IOException | JSONException e) {
            // Les documents restent lisibles à leur ancienne place.
            return;
        }
        // Rien n'est affiché à cet instant : aucun document remplacé n'est encore ouvert.
        Set<String> used = versions();
        String[] kept = documents.list();
        for (String version : kept == null ? new String[0] : kept) {
            if (!used.contains(version)) {
                new File(documents, version).delete();
            }
        }
    }

    /** Jusqu'à la 1.5, chaque document était dans la copie, sous son propre nom. */
    private void modernize() throws IOException, JSONException {
        File files = new File(current, "fichiers");
        if (!files.isDirectory()) {
            return;
        }
        File versions = new File(current, "versions");
        versions.mkdirs();
        documents.mkdirs();
        for (Map.Entry<String, JSONObject> document : latest(new File(current, "donnees/document_version.jsonl"), null).entrySet()) {
            String version = document.getValue().getString("id");
            File file = new File(files, document.getKey());
            if (document.getKey().matches(UUID) && version.matches(UUID) && file.isFile()) {
                note(versions, document.getKey(), version);
                if (!file.renameTo(new File(documents, version))) {
                    throw new IOException("Document impossible à déplacer");
                }
            }
        }
        delete(files);
    }

    /** Versions de documents déjà sur le téléphone. */
    synchronized Set<String> versions() {
        Set<String> found = new HashSet<>();
        String[] ids = new File(current, "versions").list();
        for (String id : ids == null ? new String[0] : ids) {
            String version = version(id);
            if (version != null && new File(documents, version).isFile()) {
                found.add(version);
            }
        }
        return found;
    }

    /** Empreinte donnée par l'ordinateur avec cette copie, ou nul si elle vient d'un fichier. */
    synchronized String digest() {
        File file = new File(current, DIGEST);
        try {
            return file.isFile() ? text(file) : null;
        } catch (IOException e) {
            return null;
        }
    }

    private String version(String document) {
        File file = new File(current, "versions/" + document);
        try {
            String version = file.isFile() ? text(file) : "";
            return version.matches(UUID) ? version : null;
        } catch (IOException e) {
            return null;
        }
    }

    private static void note(File versions, String document, String version) throws IOException {
        try (OutputStream out = new FileOutputStream(new File(versions, document))) {
            out.write(version.getBytes(StandardCharsets.UTF_8));
        }
    }

    /** Fichier à servir pour cette adresse, ou nul s'il n'existe pas. */
    File find(String path) {
        Matcher data = DATA.matcher(path);
        Matcher file = FILE.matcher(path);
        File found = null;
        if (data.matches()) {
            found = new File(current, "donnees/" + data.group(1));
        } else if (file.matches()) {
            String version = version(file.group(1));
            found = version != null ? new File(documents, version) : new File(current, "fichiers/" + file.group(1));
        }
        return found != null && found.isFile() ? found : null;
    }

    /** @param size taille de l'archive, ou 0 si elle est inconnue */
    void replace(InputStream archive, long size, Progress progress) throws IOException {
        replace(archive, size, null, progress);
    }

    /** @param digest voir {@link #digest} */
    synchronized void replace(InputStream archive, long size, String digest, Progress progress) throws IOException {
        delete(next);
        try {
            read(archive, size, progress);
            if (digest != null) {
                try (OutputStream out = new FileOutputStream(new File(next, DIGEST))) {
                    out.write(digest.getBytes(StandardCharsets.UTF_8));
                }
            }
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
        for (String version : versions.values()) {
            if (!digests.containsKey(version) && !new File(documents, version).isFile()) {
                throw new Refused(INCOMPLETE);
            }
        }
        keepLatest(new File(data, "document_version.jsonl"), files, digests, versions.values());
        progress.at(100);
    }

    /**
     * Vérifie chaque fichier reçu, puis range la dernière version de chaque document. Les précédentes ne servent pas ici.
     * Ranger avant de remplacer la copie ne gêne pas l'ancienne : une version ne change jamais.
     */
    private void keepLatest(File rows, File files, Map<String, String> digests, Collection<String> described) throws IOException {
        File versions = directory("versions");
        documents.mkdirs();
        try {
            for (Map.Entry<String, JSONObject> kept : latest(rows, digests).entrySet()) {
                String version = kept.getValue().getString("id");
                if (!described.contains(version)) {
                    continue;
                }
                if (!kept.getKey().matches(UUID)) {
                    throw new Refused(INCOMPLETE);
                }
                note(versions, kept.getKey(), version);
                if (digests.containsKey(version) && !new File(files, version).renameTo(new File(documents, version))) {
                    throw new IOException("Document impossible à ranger");
                }
            }
        } catch (JSONException e) {
            throw new Refused(INCOMPLETE);
        }
        delete(files);
    }

    /** Dernière version de chaque document. Refuse un fichier dont l'empreinte n'est pas celle de sa ligne. */
    private static Map<String, JSONObject> latest(File rows, Map<String, String> digests) throws IOException, JSONException {
        Map<String, JSONObject> latest = new HashMap<>();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(new FileInputStream(rows), StandardCharsets.UTF_8))) {
            for (String line = reader.readLine(); line != null; line = reader.readLine()) {
                if (line.isEmpty()) {
                    continue;
                }
                JSONObject version = new JSONObject(line);
                String digest = digests == null ? null : digests.get(version.getString("id"));
                if (digest != null && !digest.equals(version.getString("sha256").trim())) {
                    throw new Refused(INCOMPLETE);
                }
                JSONObject known = latest.get(version.getString("document_id"));
                if (known == null || known.getInt("number") < version.getInt("number")) {
                    latest.put(version.getString("document_id"), version);
                }
            }
        }
        return latest;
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
