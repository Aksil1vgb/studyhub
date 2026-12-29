package fr.studyhub.telephone;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;

/** Ce que la page reçoit à chaque adresse : l'interface, ou les cours copiés. Rien ne vient jamais du réseau. */
final class Site {

    /** Fichiers de l'interface, dans l'application. */
    interface Assets {
        /** Échoue si le fichier n'existe pas. */
        InputStream open(String path) throws IOException;
    }

    static final class Answer {
        final String type;
        /** Nul si rien n'existe à cette adresse. */
        final InputStream body;

        Answer(String type, InputStream body) {
            this.type = type;
            this.body = body;
        }
    }

    /** Un texte écrit par une IA ou recopié d'un document ne doit rien pouvoir exécuter ni charger. */
    static final String POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'";

    private final Assets assets;
    private final CourseCopy copy;

    Site(Assets assets, CourseCopy copy) {
        this.assets = assets;
        this.copy = copy;
    }

    Answer get(String path) {
        try {
            if (path.startsWith("/donnees/") || path.startsWith("/fichiers/")) {
                File file = copy.find(path);
                return new Answer(path.endsWith(".json") ? "application/json" : "application/octet-stream", file == null ? null : new FileInputStream(file));
            }
            String name = path.substring(path.lastIndexOf('/') + 1);
            // Les autres adresses sont des pages, que l'interface affiche elle-même.
            String asset = name.contains(".") ? path.substring(1) : "index.html";
            return new Answer(type(asset), assets.open(asset));
        } catch (IOException e) {
            return new Answer("text/plain", null);
        }
    }

    private static String type(String name) {
        switch (name.substring(name.lastIndexOf('.') + 1)) {
            case "html":
                return "text/html";
            case "js":
            case "mjs":
                return "text/javascript";
            case "css":
                return "text/css";
            case "svg":
                return "image/svg+xml";
            case "woff2":
                return "font/woff2";
            case "ttf":
                return "font/ttf";
            case "wasm":
                return "application/wasm";
            default:
                return "application/octet-stream";
        }
    }
}
