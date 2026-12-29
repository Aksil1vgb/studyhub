package fr.studyhub.telephone;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** Lancé par construire.sh, avec une sauvegarde faite par un vrai serveur. */
final class CourseCopyTest {

    private static int passed;

    public static void main(String[] args) throws Exception {
        byte[] backup = Files.readAllBytes(Path.of(args[0]));
        Map<String, byte[]> entries = entries(backup);
        String manifest = text(entries, "studyhub.json");
        File directory = Files.createTempDirectory("studyhub").toFile();
        CourseCopy copy = new CourseCopy(directory);

        List<Integer> shown = new ArrayList<>();
        copy.replace(new ByteArrayInputStream(backup), backup.length, shown::add);
        check("l'avancement monte jusqu'à 100", shown.stream().sorted().toList().equals(shown) && shown.getLast() == 100);
        check("les tables sont copiées telles quelles", same(copy, "/donnees/quiz_question.jsonl", entries.get("donnees/quiz_question.jsonl")));
        int documents = 0;
        for (String row : text(entries, "donnees/document_version.jsonl").split("\n")) {
            var version = new org.json.JSONObject(row);
            String path = new org.json.JSONObject(manifest).getJSONObject("files").getString(version.getString("id"));
            check("document servi : " + path, same(copy, "/fichiers/" + version.getString("document_id"), entries.get(path)));
            documents++;
        }
        check("aucun fichier en trop", documents > 0 && new File(directory, "cours/fichiers").list().length == documents);
        for (String path : List.of("/fichiers/../../secret", "/donnees/../fichiers", "/donnees/absente.jsonl", "/fichiers/", "/donnees/a/b.jsonl")) {
            check("adresse refusée : " + path, copy.find(path) == null);
        }

        // Une mauvaise archive est refusée, et la copie d'avant reste.
        refused(copy, "archive coupée", java.util.Arrays.copyOf(backup, backup.length / 2), "incomplète");
        refused(copy, "archive coupée au début", java.util.Arrays.copyOf(backup, 200), "");
        refused(copy, "autre fichier", "bonjour".getBytes(), "pas une sauvegarde");
        refused(copy, "fichier vide", new byte[0], "pas une sauvegarde");
        refused(copy, "autre ZIP", zip(Map.of("a.txt", new byte[3])), "pas une sauvegarde");
        refused(copy, "document manquant", changed(entries, e -> e.keySet().removeIf(n -> n.endsWith(".pdf"))), "incomplète");
        refused(copy, "document modifié", changed(entries, e -> e.replaceAll((n, b) -> n.endsWith(".pdf") ? new byte[10] : b)), "incomplète");
        refused(copy, "table manquante", changed(entries, e -> e.remove("donnees/quiz_question.jsonl")), "incomplète");
        refused(copy, "format plus récent", changed(entries, e -> e.put("studyhub.json", manifest.replace("\"format\":1", "\"format\":2").getBytes())), "plus récente");
        refused(copy, "identifiant dangereux", changed(entries, e -> e.put("studyhub.json", manifest.replaceFirst("\"files\":\\{\"[^\"]+", "\"files\":{\"../../x").getBytes())), "pas une sauvegarde");
        check("la copie d'avant est intacte", same(copy, "/donnees/quiz_question.jsonl", entries.get("donnees/quiz_question.jsonl")));

        // Une version plus récente de StudyHub peut ajouter des tables.
        byte[] later = changed(entries, e -> {
            e.put("studyhub.json", manifest.replaceFirst("\"schema\":\\d+", "\"schema\":99").getBytes());
            e.put("donnees/nouvelle_table.jsonl", "{}\n".getBytes());
        });
        copy.replace(new ByteArrayInputStream(later), 0, p -> { });
        check("schéma plus récent accepté", copy.find("/donnees/nouvelle_table.jsonl") != null);

        // Arrêt du téléphone entre les deux déplacements.
        check("préparation", new File(directory, "cours").renameTo(new File(directory, "cours.ancien")));
        copy.recover();
        check("copie retrouvée après un arrêt", copy.find("/donnees/quiz_question.jsonl") != null && directory.list().length == 1);
        System.out.println(passed + " vérifications réussies.");
    }

    interface Edit {
        void on(Map<String, byte[]> entries);
    }

    private static byte[] changed(Map<String, byte[]> entries, Edit edit) throws IOException {
        Map<String, byte[]> copy = new LinkedHashMap<>(entries);
        edit.on(copy);
        return zip(copy);
    }

    private static void refused(CourseCopy copy, String name, byte[] archive, String reason) throws IOException {
        try {
            copy.replace(new ByteArrayInputStream(archive), archive.length, p -> { });
        } catch (CourseCopy.Refused e) {
            check(name + " : " + e.getMessage(), e.getMessage().contains(reason));
            return;
        }
        check(name + " aurait dû être refusé", false);
    }

    private static boolean same(CourseCopy copy, String path, byte[] expected) throws IOException {
        File found = copy.find(path);
        return found != null && java.util.Arrays.equals(Files.readAllBytes(found.toPath()), expected);
    }

    private static Map<String, byte[]> entries(byte[] archive) throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(archive))) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                entries.put(entry.getName(), zip.readAllBytes());
            }
        }
        return entries;
    }

    private static byte[] zip(Map<String, byte[]> entries) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (var entry : entries.entrySet()) {
                zip.putNextEntry(new ZipEntry(entry.getKey()));
                zip.write(entry.getValue());
            }
        }
        return bytes.toByteArray();
    }

    private static String text(Map<String, byte[]> entries, String name) {
        return new String(entries.get(name), java.nio.charset.StandardCharsets.UTF_8);
    }

    private static void check(String name, boolean right) {
        if (!right) {
            throw new AssertionError(name);
        }
        passed++;
    }
}
