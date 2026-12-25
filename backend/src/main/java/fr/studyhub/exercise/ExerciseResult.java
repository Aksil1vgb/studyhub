package fr.studyhub.exercise;

/** Résultat d'un exercice, jugé par la personne après avoir comparé avec la correction. */
public enum ExerciseResult {

    SOLVED(1), PARTLY(0.5), FAILED(0);

    private final double score;

    ExerciseResult(double score) {
        this.score = score;
    }

    public double score() {
        return score;
    }
}
