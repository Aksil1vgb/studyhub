package fr.studyhub.shared;

/** Demande bien formée, mais incompatible avec les données actuelles. */
public class InvalidRequestException extends RuntimeException {

    public InvalidRequestException(String message) {
        super(message);
    }
}
