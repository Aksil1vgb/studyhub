package fr.studyhub.quiz;

/** @param explanation pourquoi ce choix est juste ou faux, vide s'il n'y en a pas */
public record Choice(String text, boolean correct, String explanation) {
}
