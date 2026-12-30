package fr.studyhub.backup;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

import fr.studyhub.auth.CurrentUser;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Téléphone")
@RestController
@RequestMapping("/api/phones")
class PhoneController {

    /**
     * @param networks noms des réseaux de l'ordinateur, ou nul si le script qui les relève n'a jamais tourné
     * @param code code à taper sur le téléphone, ou nul
     */
    record Status(List<PhonePairing.Phone> phones, List<String> networks, PhonePairing.Code code) {
    }

    private final PhonePairing pairing;
    private final PhoneNetwork network;
    private final PhoneCertificate certificate;
    private final CurrentUser currentUser;

    PhoneController(PhonePairing pairing, PhoneNetwork network, PhoneCertificate certificate, CurrentUser currentUser) {
        this.pairing = pairing;
        this.network = network;
        this.certificate = certificate;
        this.currentUser = currentUser;
    }

    @Operation(summary = "Téléphones associés, réseau actuel et code en attente")
    @GetMapping
    Status status() {
        UUID owner = currentUser.id();
        return new Status(pairing.phones(owner),
                network.known() ? network.places().stream().map(PhoneNetwork.Place::name).toList() : null,
                pairing.code(owner).orElse(null));
    }

    @Operation(summary = "Affiche un code pour associer un téléphone")
    @PostMapping("/code")
    PhonePairing.Code open() throws IOException {
        // Créé maintenant : une erreur s'affiche ici plutôt que pendant l'échange.
        certificate.fingerprint();
        return pairing.open(currentUser.id());
    }

    @Operation(summary = "Annule ce code")
    @DeleteMapping("/code")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void close() {
        pairing.close();
    }

    @Operation(summary = "Dissocie un téléphone")
    @DeleteMapping("/{device}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(@PathVariable UUID device) {
        pairing.remove(currentUser.id(), device);
    }
}
