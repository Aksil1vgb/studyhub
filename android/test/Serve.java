package fr.studyhub.telephone;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;

import com.sun.net.httpserver.HttpServer;

/**
 * Sert l'interface avec les mêmes classes que le téléphone, pour l'essayer dans un navigateur : voir `e2e/telephone/`.
 * Arguments : dossier de l'interface, sauvegarde, dossier des cours copiés, port. `POST /essai/import` copie la sauvegarde.
 */
final class Serve {

    public static void main(String[] args) throws IOException {
        Path site = Path.of(args[0]);
        CourseCopy copy = new CourseCopy(new java.io.File(args[2]));
        Site pages = new Site(path -> Files.newInputStream(site.resolve(path)), copy);
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), Integer.parseInt(args[3])), 0);
        server.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            if (path.equals("/essai/import")) {
                try (var in = Files.newInputStream(Path.of(args[1]))) {
                    copy.replace(in, 0, p -> { });
                }
                exchange.sendResponseHeaders(204, -1);
                exchange.close();
                return;
            }
            Site.Answer answer = pages.get(path);
            exchange.getResponseHeaders().add("Content-Type", answer.type);
            exchange.getResponseHeaders().add("Content-Security-Policy", Site.POLICY);
            exchange.getResponseHeaders().add("Cache-Control", "no-store");
            exchange.sendResponseHeaders(answer.body == null ? 404 : 200, answer.body == null ? -1 : 0);
            if (answer.body != null) {
                answer.body.transferTo(exchange.getResponseBody());
            }
            exchange.close();
        });
        server.start();
    }
}
