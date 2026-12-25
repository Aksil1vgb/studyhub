package fr.studyhub.backup;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/**
 * Description d'une sauvegarde, dans son fichier {@code studyhub.json}.
 *
 * @param format organisation de l'archive
 * @param schema version de la base qui a produit les données
 * @param files  chemin dans l'archive du fichier de chaque version de document
 */
record Manifest(int format, int schema, Instant createdAt, Map<UUID, String> files) {

    static final int FORMAT = 1;
    static final String ENTRY = "studyhub.json";

    static String rowsEntry(String table) {
        return "donnees/" + table + ".jsonl";
    }
}
