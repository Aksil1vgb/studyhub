package fr.studyhub.ai;

import java.text.Normalizer;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import fr.studyhub.shared.AiException;

import org.springframework.stereotype.Service;

/**
 * Choisit entre l'ordinateur et un modèle en ligne pour le mode automatique, avec des règles fixes que l'écran explique.
 * Ce choix n'autorise rien : {@link ModelGateway} vérifie chaque envoi.
 */
@Service
public class AiRouter {

    public enum Reason {
        /** Question difficile, envoyée en ligne. */
        DEMANDING,
        /** Question courante : le modèle local suffit. */
        ORDINARY,
        /** Difficile, mais aucun cours n'est choisi : rien n'autorise à envoyer ce texte. */
        NO_COURSE,
        /** Difficile, mais un cours n'est pas autorisé. */
        NOT_ALLOWED,
        /** Difficile, mais le plafond du mois est atteint. */
        LIMIT,
        /** Difficile, mais aucun modèle en ligne n'est ajouté. */
        NO_MODEL,
        /** Envoyée en ligne, sans réponse du fournisseur. */
        CLOUD_FAILED
    }

    /** {@code cloud} est nul si la réponse se rédige sur l'ordinateur. */
    public record Route(CloudModel cloud, Reason reason) {
    }

    private static final int LONG_QUESTION = 600;
    private static final Pattern DEMANDING = Pattern.compile(
            "\\b(demontre\\w*|demonstration\\w*|prouve\\w*|preuves?|justifi\\w*|corrig\\w*|correction\\w*|resou\\w*|"
                    + "resolution\\w*|raisonnement\\w*|contre-exemples?|(pas a|etape par) (pas|etape))\\b");

    private final CloudStore store;

    AiRouter(CloudStore store) {
        this.store = store;
    }

    /** Démonstration, correction, résolution ou longue question. */
    public static boolean isDemanding(String question) {
        String plain = Normalizer.normalize(question, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase();
        return question.length() >= LONG_QUESTION || DEMANDING.matcher(plain).find();
    }

    public CloudModel model(UUID ownerId, UUID id) {
        return store.model(ownerId, id)
                .orElseThrow(() -> AiException.cloud("Ce modèle en ligne a été supprimé. Choisis-en un autre.", null));
    }

    /** Modèle proposé pour l'IA en ligne, s'il existe encore. */
    public Optional<CloudModel> preferredModel(UUID ownerId) {
        UUID chosen = store.settings(ownerId).cloudModelId();
        return chosen == null ? Optional.empty() : store.model(ownerId, chosen);
    }

    /** {@code courseIds} : tous les cours présents dans la demande, historique compris. */
    public Route automatic(UUID ownerId, boolean demanding, Set<UUID> courseIds) {
        if (!demanding) {
            return new Route(null, Reason.ORDINARY);
        }
        CloudModel model = preferredModel(ownerId).orElse(null);
        if (model == null) {
            return new Route(null, Reason.NO_MODEL);
        }
        if (courseIds.isEmpty()) {
            return new Route(null, Reason.NO_COURSE);
        }
        if (!store.blocked(ownerId, model.providerId(), courseIds).isEmpty()) {
            return new Route(null, Reason.NOT_ALLOWED);
        }
        if (store.spentThisMonth(ownerId).compareTo(store.settings(ownerId).monthlyLimit()) >= 0) {
            return new Route(null, Reason.LIMIT);
        }
        return new Route(model, Reason.DEMANDING);
    }
}
