package fr.studyhub.ai;

import java.nio.charset.StandardCharsets;

import fr.studyhub.shared.AiException;

import org.springframework.security.crypto.encrypt.BytesEncryptor;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.stereotype.Component;

/** Chiffre les clés d'API (AES-GCM) avec un secret gardé hors de la base : une copie de la base ne suffit pas à les lire. */
@Component
class CloudKeys {

    /** Le secret est déjà aléatoire et propre à chaque installation : ce sel n'a pas à l'être. */
    private static final String SALT = "73747564796875622d636c6573";

    private final BytesEncryptor encryptor;

    CloudKeys(AiProperties properties) {
        this.encryptor = Encryptors.stronger(properties.cloud().keySecret(), SALT);
    }

    byte[] encrypt(String key) {
        return encryptor.encrypt(key.getBytes(StandardCharsets.UTF_8));
    }

    String decrypt(byte[] encrypted, String provider) {
        try {
            return new String(encryptor.decrypt(encrypted), StandardCharsets.UTF_8);
        } catch (IllegalStateException | IllegalArgumentException e) {
            throw AiException.cloud("La clé de %s n'est plus lisible, sans doute parce que le fichier .env a changé. "
                    .formatted(provider) + "Saisis-la à nouveau dans Paramètres, IA en ligne.", e);
        }
    }
}
