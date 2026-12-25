package fr.studyhub.flashcard;

/** Comment la personne s'est souvenue de la réponse. L'ordre compte : il est enregistré de 1 à 4. */
enum Rating {
    AGAIN, HARD, GOOD, EASY;

    int number() {
        return ordinal() + 1;
    }

    static Rating of(int number) {
        return values()[number - 1];
    }
}
