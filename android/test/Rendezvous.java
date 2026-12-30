package fr.studyhub.telephone;

import java.io.File;
import java.io.FilterInputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * `COUPURE=n` dans l'environnement arrête tout après n octets, comme un téléphone éteint en plein échange.
 * Tient le rôle du téléphone pour un échange, avec les mêmes classes que l'application : voir `e2e/telephone/`.
 * Arguments : adresse et port où attendre, dossier de l'application, fichier de progression, code d'association (facultatif).
 */
final class Rendezvous {

    /** Connexion qui s'arrête net, avec le programme. */
    private static final class Fragile extends Socket {
        private long left = Long.parseLong(System.getenv().getOrDefault("COUPURE", "" + Long.MAX_VALUE));

        private synchronized void count(int bytes) {
            left -= bytes;
            if (left < 0) {
                Runtime.getRuntime().halt(9);
            }
        }

        @Override
        public InputStream getInputStream() throws IOException {
            return new FilterInputStream(super.getInputStream()) {
                @Override
                public int read(byte[] bytes, int offset, int length) throws IOException {
                    int read = super.read(bytes, offset, Math.min(length, 512));
                    count(Math.max(read, 0));
                    return read;
                }
            };
        }

        @Override
        public OutputStream getOutputStream() throws IOException {
            return new FilterOutputStream(super.getOutputStream()) {
                @Override
                public void write(byte[] bytes, int offset, int length) throws IOException {
                    count(length);
                    out.write(bytes, offset, length);
                }
            };
        }
    }

    private static final class Server extends ServerSocket {
        Server(int port, InetAddress address) throws IOException {
            super(port, 1, address);
        }

        @Override
        public Socket accept() throws IOException {
            Socket socket = new Fragile();
            implAccept(socket);
            return socket;
        }
    }

    public static void main(String[] args) throws Exception {
        File directory = new File(args[2]);
        CourseCopy copy = new CourseCopy(directory);
        copy.recover();
        String changes = Files.readString(Path.of(args[3]));
        Computer computer = new Computer(directory, copy, () -> changes);
        try (ServerSocket server = new Server(Integer.parseInt(args[1]), InetAddress.getByName(args[0]))) {
            server.setSoTimeout(30_000);
            for (int attempt = 0;; attempt++) {
                try (Socket socket = server.accept()) {
                    Computer.Outcome outcome = computer.talk(socket, args.length > 4 ? args[4] : null, "Essai", p -> { });
                    System.out.println("{\"changed\":" + outcome.changed + ",\"sent\":" + outcome.sent + ",\"error\":"
                            + (outcome.error == null ? "null" : org.json.JSONObject.quote(outcome.error)) + "}");
                    return;
                } catch (Computer.Refused e) {
                    System.out.println("{\"refused\":" + org.json.JSONObject.quote(e.getMessage()) + "}");
                    return;
                } catch (Computer.Stranger e) {
                    if (attempt == 1) {
                        System.out.println("{\"stranger\":true}");
                        return;
                    }
                }
            }
        }
    }
}
