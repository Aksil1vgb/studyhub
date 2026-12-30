package fr.studyhub.telephone;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.util.Log;

/**
 * Le partage de connexion de ce téléphone. Aucune fonction publique d'Android ne donne son adresse.
 * On lit d'abord l'annonce qu'Android garde à jour, qui nomme les cartes réseau du partage. Sans elle, on cherche une
 * carte réseau privée qui n'appartient à aucune des connexions du téléphone.
 */
final class Hotspot {

    private static final String TAG = "StudyHub";
    private static final String ANNOUNCE = "android.net.conn.TETHER_STATE_CHANGED";
    private static final String ANNOUNCED_CARDS = "tetherArray";
    /** NetworkCapabilities.NET_CAPABILITY_LOCAL_NETWORK, public depuis Android 15. */
    private static final int LOCAL_NETWORK = 36;
    /** « v4-… » double la connexion mobile, « tun » est un VPN, « p2p » un appareil en Wi-Fi Direct. */
    private static final String NEVER_SHARED = "(v4-|tun|rmnet|ccmni|p2p|dummy).*";

    /** Nulle si le partage n'est pas trouvé. */
    final InetAddress address;
    /** Une phrase courte, sans nom de réseau, à montrer si le partage n'est pas trouvé. */
    final String seen;

    private Hotspot(InetAddress address, String seen) {
        this.address = address;
        this.seen = seen;
    }

    static Hotspot look(Context context) {
        List<String> announced = null;
        List<String> used = new ArrayList<>();
        List<String> cards = new ArrayList<>();
        InetAddress shared = null;
        InetAddress guessed = null;
        String problem = "";
        try {
            announced = announced(context);
            used(context, used);
            for (NetworkInterface card : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                InetAddress address = card.isUp() && !card.isLoopback() ? privateAddress(card) : null;
                if (address == null) {
                    continue;
                }
                String name = card.getName();
                cards.add(name + " " + address.getHostAddress());
                if (announced != null && announced.contains(name)) {
                    shared = shared == null ? address : shared;
                } else if (!used.contains(name) && !card.isPointToPoint() && !name.matches(NEVER_SHARED)) {
                    guessed = guessed == null ? address : guessed;
                }
            }
        } catch (SocketException | RuntimeException e) {
            Log.w(TAG, "Partage de connexion introuvable", e);
            problem = " ; erreur " + e.getClass().getSimpleName();
        }
        String seen = "partage annoncé : " + list(announced) + " ; cartes : " + list(cards) + " ; connexions : " + list(used) + problem;
        return new Hotspot(shared != null ? shared : guessed, seen);
    }

    /** Cartes réseau du partage selon Android, ou nul s'il n'annonce rien. */
    private static List<String> announced(Context context) {
        // Sans récepteur : rend tout de suite la dernière annonce.
        Intent last = context.registerReceiver(null, new IntentFilter(ANNOUNCE));
        Bundle extras = last == null ? null : last.getExtras();
        return extras == null ? null : extras.getStringArrayList(ANNOUNCED_CARDS);
    }

    /** Cartes des connexions que le téléphone utilise. Un Android récent y range aussi son propre partage : on l'écarte. */
    private static void used(Context context, List<String> names) {
        ConnectivityManager connections = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        for (Network network : connections.getAllNetworks()) {
            LinkProperties link = connections.getLinkProperties(network);
            NetworkCapabilities abilities = connections.getNetworkCapabilities(network);
            boolean local = abilities != null && abilities.hasCapability(LOCAL_NETWORK);
            if (link != null && link.getInterfaceName() != null && !local) {
                names.add(link.getInterfaceName());
            }
        }
    }

    private static InetAddress privateAddress(NetworkInterface card) {
        for (InetAddress address : Collections.list(card.getInetAddresses())) {
            if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                return address;
            }
        }
        return null;
    }

    private static String list(Collection<String> names) {
        if (names == null) {
            return "rien";
        }
        return names.isEmpty() ? "aucune" : String.join(", ", names);
    }
}
