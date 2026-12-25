package fr.studyhub.backup;

import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Chemins lisibles et uniques, valables sous Windows quand l'archive est décompressée. */
class ArchivePaths {

    // Windows limite un chemin complet à 260 caractères : quatre dossiers et un fichier doivent y tenir.
    private static final int MAX_FOLDER = 40;
    private static final int MAX_FILE = 80;

    private final Set<String> used = new HashSet<>();

    String unique(String folder, String fileName) {
        int dot = fileName.lastIndexOf('.');
        String extension = dot > 0 && fileName.length() - dot <= 10 ? fileName.substring(dot) : "";
        String base = clean(fileName.substring(0, fileName.length() - extension.length()), MAX_FILE);
        String safeExtension = extension.replaceAll("[^.\\p{L}\\p{N}]", "_");
        String path = folder + "/" + base + safeExtension;
        for (int i = 2; !used.add(path.toLowerCase(Locale.ROOT)); i++) {
            path = folder + "/" + base + " (" + i + ")" + safeExtension;
        }
        return path;
    }

    static String folder(String name) {
        return clean(name, MAX_FOLDER);
    }

    private static String clean(String name, int max) {
        String safe = name.replaceAll("[<>:\"/\\\\|?*\\p{Cntrl}]", "_").strip();
        if (safe.length() > max) {
            safe = safe.substring(0, max);
        }
        // Windows retire les points et espaces de fin, et réserve quelques noms.
        safe = safe.replaceAll("[. ]+$", "");
        if (safe.isEmpty() || safe.matches("(?i)(con|prn|aux|nul|com\\d|lpt\\d)(\\..*)?")) {
            return "_" + safe;
        }
        return safe;
    }
}
