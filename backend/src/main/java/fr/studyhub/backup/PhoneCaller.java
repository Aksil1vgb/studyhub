package fr.studyhub.backup;

import java.io.IOException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * Appelle le téléphone quand l'ordinateur est sur son partage de connexion. C'est l'ordinateur qui appelle :
 * il n'ouvre donc aucun accès, ni là ni ailleurs. Sur un réseau inconnu, il n'appelle personne.
 */
@Component
class PhoneCaller implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(PhoneCaller.class);
    private static final long PAUSE_MILLIS = 3_000;

    private final PhoneNetwork network;
    private final PhonePairing pairing;
    private final PhoneSync sync;
    private final int port;
    private volatile Thread thread;

    PhoneCaller(PhoneNetwork network, PhonePairing pairing, PhoneSync sync, @Value("${studyhub.phone.port}") int port) {
        this.network = network;
        this.pairing = pairing;
        this.sync = sync;
        this.port = port;
    }

    /** Un tour : appelle les réseaux attendus. Pendant une association, le réseau n'est pas encore connu. */
    void turn() {
        for (PhoneNetwork.Place place : network.places()) {
            if (!pairing.waiting() && !pairing.expects(place.name())) {
                continue;
            }
            try {
                sync.call(place.gateway(), port, place.name());
            } catch (IOException e) {
                // Application fermée ou partage coupé en plein échange : rien n'est à moitié fait, on recommence.
                log.info("Échange avec le téléphone interrompu : {}", e.toString());
            }
        }
    }

    private void run() {
        while (thread == Thread.currentThread()) {
            try {
                turn();
            } catch (RuntimeException e) {
                log.warn("Synchronisation avec le téléphone impossible", e);
            }
            try {
                Thread.sleep(PAUSE_MILLIS);
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    @Override
    public void start() {
        thread = Thread.ofVirtual().name("telephone").unstarted(this::run);
        thread.start();
    }

    @Override
    public void stop() {
        Thread running = thread;
        thread = null;
        if (running != null) {
            running.interrupt();
        }
    }

    @Override
    public boolean isRunning() {
        return thread != null;
    }
}
