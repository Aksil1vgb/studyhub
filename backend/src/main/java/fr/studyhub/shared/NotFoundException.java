package fr.studyhub.shared;

/** Ressource absente, ou appartenant à un autre compte : la réponse est la même dans les deux cas. */
public class NotFoundException extends RuntimeException {

    public NotFoundException(String message) {
        super(message);
    }
}
