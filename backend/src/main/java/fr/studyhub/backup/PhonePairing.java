package fr.studyhub.backup;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Téléphones associés. Un code affiché ici et tapé là-bas prouve aux deux qu'ils se parlent sans intermédiaire :
 * chacun signe avec lui l'empreinte du certificat qu'il voit. Le code ne circule jamais.
 */
@Component
class PhonePairing {

    record Phone(UUID device, String name, String network, Instant pairedAt, Instant lastSyncAt) {
    }

    record Code(String value, Instant expiresAt) {
    }

    /** Réponse à un téléphone qui a prouvé qu'il connaît le code. */
    record Accepted(UUID owner, String token, String proof) {
    }

    private record Pending(UUID owner, Code code) {
    }

    /** Sans I, L, O ni U, faciles à confondre. 16 caractères font 80 bits : trop pour essayer tous les codes. */
    private static final String LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    private static final int CODE_LENGTH = 16;
    private static final Duration CODE_LIFE = Duration.ofMinutes(10);
    private static final int MAX_FAILURES = 5;
    private static final int NAME_LENGTH = 60;

    private final JdbcClient jdbc;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();
    private Pending pending;
    private int failures;

    @Autowired
    PhonePairing(JdbcClient jdbc) {
        this(jdbc, Clock.systemUTC());
    }

    PhonePairing(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** Remplace le code précédent. */
    synchronized Code open(UUID owner) {
        StringBuilder value = new StringBuilder();
        for (int i = 0; i < CODE_LENGTH; i++) {
            value.append(LETTERS.charAt(random.nextInt(LETTERS.length())));
        }
        failures = 0;
        pending = new Pending(owner, new Code(value.toString(), clock.instant().plus(CODE_LIFE)));
        return pending.code();
    }

    synchronized void close() {
        pending = null;
    }

    synchronized Optional<Code> code(UUID owner) {
        return waiting() && pending.owner().equals(owner) ? Optional.of(pending.code()) : Optional.empty();
    }

    /** Vrai si un code attend d'être tapé. */
    synchronized boolean waiting() {
        if (pending != null && !clock.instant().isBefore(pending.code().expiresAt())) {
            pending = null;
        }
        return pending != null;
    }

    /** Un code ne sert qu'une fois, et cinq erreurs l'annulent. */
    synchronized Optional<Accepted> accept(UUID device, String name, String network, String nonce, String proof,
            String fingerprint) {
        if (!waiting() || nonce == null || nonce.length() < 32 || proof == null) {
            return Optional.empty();
        }
        String code = pending.code().value();
        if (!same(proof, sign(code, "telephone", fingerprint, nonce, device.toString()))) {
            if (++failures >= MAX_FAILURES) {
                pending = null;
            }
            return Optional.empty();
        }
        UUID owner = pending.owner();
        pending = null;
        byte[] secret = new byte[32];
        random.nextBytes(secret);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        String shown = name == null || name.isBlank() ? "Téléphone" : name.strip();
        jdbc.sql("""
                insert into phone_pairing (owner_id, device_id, name, network, token_hash) values (?, ?, ?, ?, ?)
                on conflict (owner_id, device_id) do update set name = excluded.name, network = excluded.network,
                    token_hash = excluded.token_hash, paired_at = now(), last_sync_at = null
                """).params(owner, device, shown.substring(0, Math.min(NAME_LENGTH, shown.length())), network, hash(token)).update();
        return Optional.of(new Accepted(owner, token, sign(code, "ordinateur", fingerprint, nonce, token)));
    }

    /** Compte auquel ce téléphone est associé, ou rien si le jeton n'est pas le sien. */
    Optional<UUID> owner(UUID device, String token) {
        return token == null ? Optional.empty()
                : jdbc.sql("select owner_id from phone_pairing where device_id = ? and token_hash = ?")
                        .params(device, hash(token)).query(UUID.class).optional();
    }

    boolean expects(String network) {
        return jdbc.sql("select exists (select 1 from phone_pairing where network = ?)").param(network)
                .query(Boolean.class).single();
    }

    void synced(UUID owner, UUID device) {
        jdbc.sql("update phone_pairing set last_sync_at = now() where owner_id = ? and device_id = ?")
                .params(owner, device).update();
    }

    List<Phone> phones(UUID owner) {
        return jdbc.sql("""
                select device_id as device, name, network, paired_at, last_sync_at from phone_pairing
                where owner_id = ? order by paired_at
                """).param(owner).query(Phone.class).list();
    }

    void remove(UUID owner, UUID device) {
        jdbc.sql("delete from phone_pairing where owner_id = ? and device_id = ?").params(owner, device).update();
    }

    /** Même calcul dans {@code Computer.java}, côté Android. */
    static String sign(String code, String... parts) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(code.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(String.join("\n", parts).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Durée indépendante de l'endroit où les deux textes diffèrent. */
    private static boolean same(String a, String b) {
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }
}
