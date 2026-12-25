package fr.studyhub.shared;

/** Fichier refusé à l'import : format non pris en charge, protégé, vide ou trop gros. */
public class UnusableFileException extends RuntimeException {

    public UnusableFileException(String message) {
        super(message);
    }
}
