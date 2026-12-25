package fr.studyhub.ingestion;

/** {@code TO_REVIEW} : lu, mais pas encore relu par l'utilisateur. L'IA n'utilise que ce qui est {@code VALIDATED}. */
public enum AnalysisState {
    PENDING, RUNNING, TO_REVIEW, VALIDATED, FAILED
}
