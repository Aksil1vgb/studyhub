package fr.studyhub.ai;

/** Reçoit la réponse au fil de sa rédaction. */
public interface AiListener {

    /** Le modèle réfléchit avant de répondre. Peut être appelé plusieurs fois. */
    default void thinking() {
    }

    void text(String part);
}
