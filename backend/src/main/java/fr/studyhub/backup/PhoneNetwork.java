package fr.studyhub.backup;

import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Objects;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Réseaux auxquels l'ordinateur est connecté. Un conteneur ne les voit pas : {@code scripts/reseau.ps1} les note
 * dans un fichier, une ligne « adresse de la passerelle|nom du réseau » chacun.
 * Sur le partage de connexion d'un téléphone, la passerelle est le téléphone.
 */
@Component
class PhoneNetwork {

    record Place(InetAddress gateway, String name) {
    }

    private static final Pattern IPV4 = Pattern.compile("\\d{1,3}(\\.\\d{1,3}){3}");
    private static final int MAX_BYTES = 10_000;

    private final Path file;

    PhoneNetwork(@Value("${studyhub.phone.network-file}") Path file) {
        this.file = file;
    }

    /** Faux tant que le script n'a jamais tourné. */
    boolean known() {
        return Files.isRegularFile(file);
    }

    List<Place> places() {
        try {
            if (!known() || Files.size(file) > MAX_BYTES) {
                return List.of();
            }
            // Windows PowerShell écrit une marque au début des fichiers UTF-8.
            return new String(Files.readAllBytes(file), StandardCharsets.UTF_8).replace("\uFEFF", "").lines()
                    .map(PhoneNetwork::place).filter(Objects::nonNull).toList();
        } catch (IOException e) {
            // Lu pendant son écriture : la prochaine lecture sera bonne.
            return List.of();
        }
    }

    /** Une adresse privée écrite en chiffres, rien d'autre : jamais un nom à chercher, jamais une adresse d'Internet. */
    private static Place place(String line) {
        String[] parts = line.strip().split("\\|", 2);
        if (parts.length < 2 || parts[1].isBlank() || !IPV4.matcher(parts[0]).matches()) {
            return null;
        }
        try {
            // En chiffres : aucune recherche de nom.
            InetAddress address = InetAddress.getByName(parts[0]);
            return address.isSiteLocalAddress() ? new Place(address, parts[1].strip()) : null;
        } catch (UnknownHostException e) {
            return null;
        }
    }
}
