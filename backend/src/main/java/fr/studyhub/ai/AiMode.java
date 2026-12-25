package fr.studyhub.ai;

/** Où une réponse peut être rédigée. Choisir un mode n'autorise l'envoi d'aucun cours. */
public enum AiMode {
    /** Tout reste sur l'ordinateur, même en cas d'erreur. */
    LOCAL,
    /** En ligne pour une question difficile dont tous les cours sont autorisés, sinon sur l'ordinateur. */
    AUTOMATIC,
    /** En ligne, ou refus si un cours n'est pas autorisé. */
    CLOUD
}
