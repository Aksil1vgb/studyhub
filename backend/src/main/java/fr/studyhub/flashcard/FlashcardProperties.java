package fr.studyhub.flashcard;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** {@code newPerDay} : nouvelles cartes proposées par jour, avant que la personne en demande d'autres. */
@ConfigurationProperties("studyhub.flashcards")
record FlashcardProperties(int newPerDay) {
}
