package fr.studyhub.quiz;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class StatementTest {

    @ParameterizedTest
    @ValueSource(strings = {"Dans le code suivant, que contient la variable y après l'appel à la méthode m ?",
            "Que fait ce programme ?", "Que vaut x dans l'extrait de code ci-dessous ?", "D'après la figure 3, quel sommet est isolé ?",
            "Quel est le parcours en largeur du graphe suivant ?", "Combien de lignes a le tableau précédent ?"})
    void reconnaitCeQuiManque(String statement) {
        assertThat(Statement.incomplete(statement)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"Que donne le tourniquet ?", "Que vaut l'expression suivante : 3 + 4 * 2 ?",
            "Dans le code suivant, que vaut y ?\n\n```\nint y = 1;\n```", "Quelle est la complexité d'une méthode récursive ?",
            "Que fait ce code : int x = 0; x++; ?", "Quel est l'état suivant du processus élu ?", "Un graphe donné a-t-il un cycle ?"})
    void laisseUnEnonceComplet(String statement) {
        assertThat(Statement.incomplete(statement)).isFalse();
    }

    @Test
    void metLeCodeAPart() {
        String code = Statement.unfenced("```java\n  int y = 1;\n    y++;\n```");
        assertThat(code).isEqualTo("  int y = 1;\n    y++;");
        String statement = Statement.of("Que vaut y ?", code);
        assertThat(statement).isEqualTo("Que vaut y ?\n\n```\n  int y = 1;\n    y++;\n```");
        assertThat(Statement.withoutCode(statement)).isEqualTo("Que vaut y ?");
        assertThat(Statement.of("Que vaut y ?", "")).isEqualTo("Que vaut y ?");
        assertThat(Statement.of(statement, code)).isEqualTo(statement);
    }
}
