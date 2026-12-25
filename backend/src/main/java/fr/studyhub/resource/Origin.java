package fr.studyhub.resource;

/** D'où vient le texte d'un contenu pour réviser. */
public enum Origin {
    /** Recopié d'un document. */
    DOCUMENT,
    /** Rédigé par un modèle d'après un passage d'un document. */
    AI,
    /** Tiré au hasard et corrigé par un calcul de StudyHub, sans modèle. */
    COMPUTED,
    /** Écrit à la main. */
    USER
}
