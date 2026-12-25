package fr.studyhub.shared;

/** Un modèle n'a pas pu répondre. Le reste de l'application continue de fonctionner. */
public class AiException extends RuntimeException {

    public enum Code {
        /** Ollama est arrêté ou injoignable. */
        AI_UNAVAILABLE,
        AI_MODEL_MISSING,
        /** Ollama a répondu par une erreur, ou n'a plus rien envoyé pendant trop longtemps. */
        AI_FAILED,
        /** Le fournisseur en ligne n'a pas répondu, ou le plafond de dépense est atteint. */
        CLOUD_FAILED
    }

    private final Code code;

    private AiException(Code code, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
    }

    public static AiException unavailable(Throwable cause) {
        return new AiException(Code.AI_UNAVAILABLE,
                "Ollama ne répond pas. Il lui faut parfois jusqu'à trois minutes après l'allumage du PC. "
                        + "Sinon, ouvre Ollama depuis le menu Démarrer de Windows.", cause);
    }

    public static AiException missing(String model) {
        return new AiException(Code.AI_MODEL_MISSING, model == null
                ? "Aucun modèle de conversation n'est installé dans Ollama."
                : "Le modèle « %s » n'est pas installé sur cet ordinateur.".formatted(model), null);
    }

    public static AiException searchModelMissing(String model) {
        return new AiException(Code.AI_MODEL_MISSING, ("La recherche dans tes documents a besoin du modèle « %1$s ». "
                + "Dans un terminal, lance « ollama pull %1$s ».").formatted(model), null);
    }

    public static AiException failed(Throwable cause) {
        return new AiException(Code.AI_FAILED, "Le modèle n'a pas pu répondre. "
                + "Ferme les applications qui utilisent beaucoup de mémoire, ou choisis un modèle plus petit.", cause);
    }

    /** Le modèle a répondu, mais sa réponse n'est pas assez sûre. {@code message} est affiché tel quel. */
    public static AiException unsure(String message) {
        return new AiException(Code.AI_FAILED, message, null);
    }

    /** {@code message} est affiché tel quel. */
    public static AiException cloud(String message, Throwable cause) {
        return new AiException(Code.CLOUD_FAILED, message, cause);
    }

    public Code code() {
        return code;
    }
}
