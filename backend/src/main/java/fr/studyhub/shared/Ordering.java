package fr.studyhub.shared;

import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;

public final class Ordering {

    private Ordering() {
    }

    /**
     * Vérifie que l'ordre demandé contient exactement les éléments existants, une fois chacun.
     * Un écart signifie que l'écran affichait une liste périmée.
     */
    public static void requireSameElements(Collection<UUID> existing, List<UUID> requested) {
        if (requested.size() != existing.size() || !new HashSet<>(requested).equals(new HashSet<>(existing))) {
            throw new InvalidRequestException("La liste a changé entre-temps. Recharge la page, puis réessaie.");
        }
    }
}
