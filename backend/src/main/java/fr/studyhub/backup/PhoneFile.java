package fr.studyhub.backup;

import java.util.List;
import java.util.UUID;

import tools.jackson.databind.JsonNode;

/**
 * Fichier enregistré par l'application Android, voir {@code android/src} et {@code frontend/src/phone/rows.ts}.
 *
 * @param last numéro du dernier changement fait sur le téléphone
 */
record PhoneFile(Integer format, UUID device, Long last, List<Change> changes) {

    static final int FORMAT = 1;

    /** @param row ligne de la table, ou nulle si elle a été supprimée */
    record Change(long number, String table, String key, JsonNode row) {

        boolean deleted() {
            return row == null || row.isNull();
        }

        /** Partie de la clé avant « | » : la série d'une réponse, l'examen d'un exercice. */
        UUID parent() {
            return UUID.fromString(key.split("\\|")[0]);
        }

        String text(String column) {
            JsonNode value = row.path(column);
            return value.isNull() || value.isMissingNode() ? null : value.asString();
        }

        UUID id(String column) {
            String value = text(column);
            return value == null ? null : UUID.fromString(value);
        }
    }
}
