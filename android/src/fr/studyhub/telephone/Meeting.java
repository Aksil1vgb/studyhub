package fr.studyhub.telephone;

import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.os.Build;
import android.util.Log;

/**
 * Attend l'appel de l'ordinateur sur le partage de connexion, tant que l'application est affichée.
 * N'attend jamais sur un autre réseau : ni sur le Wi-Fi auquel le téléphone est connecté, ni sur la 4G.
 */
final class Meeting extends Thread {

    interface Listener {
        /** Appelé sur le fil de cette attente. Les textes sont prêts à afficher. */
        void changed();

        /** De nouveaux cours sont en place. */
        void coursesChanged();
    }

    private static final String TAG = "StudyHub";
    private static final int PORT = 8490;
    private static final int LOOK_MILLIS = 2_000;
    /** Sans nouveau changement ici, l'ordinateur peut quand même avoir de nouveaux cours. */
    private static final long AGAIN_MILLIS = 5 * 60_000;
    /** Le temps de finir une série de réponses. */
    private static final long SEND_MILLIS = 20_000;

    private final Context context;
    private final Computer computer;
    private final Changes changes;
    private final Listener listener;
    private volatile boolean stopped;
    private ServerSocket server;

    // Lus par l'écran.
    private String code;
    private boolean sharing;
    private int percent = -1;
    private String error;

    private boolean asked = true;
    private long lastTalk;
    private long sent = -1;

    Meeting(Context context, Computer computer, Changes changes, Listener listener) {
        super("rendez-vous");
        this.context = context.getApplicationContext();
        this.computer = computer;
        this.changes = changes;
        this.listener = listener;
    }

    /** Un code pour associer l'ordinateur, ou nul pour synchroniser maintenant. */
    synchronized void ask(String typed) {
        code = typed;
        asked = true;
        error = null;
        notifyAll();
    }

    synchronized void cancelCode() {
        code = null;
        close();
    }

    synchronized boolean pairing() {
        return code != null;
    }

    /** Code tapé qui attend encore, ou nul. */
    synchronized String code() {
        return code;
    }

    synchronized boolean sharing() {
        return sharing;
    }

    /** Avancement de la copie des cours, ou -1. */
    synchronized int percent() {
        return percent;
    }

    synchronized String error() {
        return error;
    }

    /** Un échange déjà commencé se termine : l'ordinateur et la copie supportent aussi une coupure. */
    void end() {
        stopped = true;
        synchronized (this) {
            close();
            notifyAll();
        }
    }

    private void close() {
        if (server != null) {
            try {
                server.close();
            } catch (IOException e) {
                Log.w(TAG, "Attente mal fermée", e);
            }
            server = null;
        }
    }

    @Override
    public void run() {
        while (!stopped) {
            InetAddress address = sharedAddress();
            boolean found = address != null;
            boolean news;
            synchronized (this) {
                news = sharing != found;
                sharing = found;
            }
            if (news) {
                listener.changed();
            }
            boolean met = found && wanted();
            if (met) {
                meet(address);
            }
            synchronized (this) {
                if (!stopped && !met) {
                    try {
                        wait(LOOK_MILLIS);
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            }
        }
    }

    private boolean wanted() {
        synchronized (this) {
            if (code != null) {
                return true;
            }
        }
        if (!computer.paired()) {
            return false;
        }
        long since = System.currentTimeMillis() - lastTalk;
        synchronized (this) {
            if (asked || since < 0 || since > AGAIN_MILLIS) {
                return true;
            }
        }
        return since > SEND_MILLIS && changes.last() != sent;
    }

    /** Attend un appel quelques secondes, puis rend la main : le partage a pu s'arrêter. */
    private void meet(InetAddress address) {
        Socket socket = null;
        try {
            ServerSocket waiting = new ServerSocket();
            synchronized (this) {
                if (stopped) {
                    waiting.close();
                    return;
                }
                server = waiting;
            }
            waiting.setReuseAddress(true);
            waiting.bind(new InetSocketAddress(address, PORT), 1);
            waiting.setSoTimeout(5 * LOOK_MILLIS);
            socket = waiting.accept();
        } catch (SocketTimeoutException e) {
            // Personne n'a appelé : l'ordinateur n'est pas encore là.
        } catch (IOException e) {
            Log.w(TAG, "Attente impossible ou annulée", e);
            pause();
        } finally {
            synchronized (this) {
                close();
            }
        }
        if (socket != null) {
            talk(socket);
        }
    }

    private void talk(Socket socket) {
        String typed;
        String before = computer.token();
        synchronized (this) {
            typed = code;
            percent = 0;
        }
        listener.changed();
        String problem = null;
        boolean courses = false;
        try {
            Computer.Outcome outcome = computer.talk(socket, typed, Build.MODEL, new CourseCopy.Progress() {
                @Override
                public void at(int value) {
                    synchronized (Meeting.this) {
                        percent = value;
                    }
                    listener.changed();
                }
            });
            problem = outcome.error;
            courses = outcome.changed;
            sent = outcome.sent;
            done(typed);
        } catch (Computer.Stranger e) {
            Log.w(TAG, "Appel d'un appareil inconnu");
            // Pas de boucle rapide si cet appareil insiste.
            pause();
        } catch (Computer.Refused | CourseCopy.Refused e) {
            problem = e.getMessage();
            done(typed);
        } catch (IOException | RuntimeException e) {
            Log.w(TAG, "Échange interrompu", e);
            problem = "La connexion avec l’ordinateur a été coupée. Rien n’est perdu, un nouvel essai commence tout seul.";
            String after = computer.token();
            if (after != null && !after.equals(before)) {
                // Le code a servi : la suite passe par l'association.
                synchronized (this) {
                    code = null;
                }
            }
            pause();
        } finally {
            try {
                socket.close();
            } catch (IOException e) {
                Log.w(TAG, "Connexion mal fermée", e);
            }
        }
        synchronized (this) {
            percent = -1;
            error = problem;
        }
        if (courses) {
            listener.coursesChanged();
        } else {
            listener.changed();
        }
    }

    private synchronized void done(String typed) {
        lastTalk = System.currentTimeMillis();
        asked = false;
        // Un autre code a pu être tapé pendant l'échange.
        if (typed != null && typed.equals(code)) {
            code = null;
        }
    }

    private synchronized void pause() {
        if (!stopped) {
            try {
                wait(LOOK_MILLIS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    /**
     * Adresse du téléphone sur son propre partage, ou nul. Android ne dit pas laquelle : c'est celle d'une carte réseau
     * privée qui n'appartient à aucune des connexions utilisées par le téléphone.
     */
    private InetAddress sharedAddress() {
        try {
            Set<String> used = new HashSet<>();
            ConnectivityManager connections = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            for (Network network : connections.getAllNetworks()) {
                LinkProperties link = connections.getLinkProperties(network);
                if (link != null && link.getInterfaceName() != null) {
                    used.add(link.getInterfaceName());
                }
            }
            for (NetworkInterface card : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                // « v4-… » double la connexion mobile, « tun » est un VPN, « p2p » un appareil en Wi-Fi Direct.
                if (used.contains(card.getName()) || !card.isUp() || card.isLoopback() || card.isPointToPoint()
                        || card.getName().matches("(v4-|tun|rmnet|ccmni|p2p|dummy).*")) {
                    continue;
                }
                for (InetAddress address : Collections.list(card.getInetAddresses())) {
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                        return address;
                    }
                }
            }
        } catch (SocketException | RuntimeException e) {
            Log.w(TAG, "Partage de connexion introuvable", e);
        }
        return null;
    }
}
