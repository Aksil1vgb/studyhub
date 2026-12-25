package fr.studyhub.assistant;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class CitationsTest {

    @Test
    void gardeSeulementLesPassagesFournis() {
        var checked = Citations.check("Vrai [S1]. Groupé [S2, S9 et 3]. Inventé [S7].\nFin [S4] ?", 3);
        assertThat(checked.text()).isEqualTo("Vrai [S1]. Groupé [S2][S3]. Inventé.\nFin ?");
        assertThat(checked.numbers()).containsExactly(1, 2, 3);
    }

    @Test
    void neToucheNiAuxTableauxDeCodeNiAuxListes() {
        String text = "- `t[S]` et t[12], t[i]\n  - sous-point\n";
        assertThat(Citations.check(text, 3).text()).isEqualTo(text);
        assertThat(Citations.strip("Un [S1] deux [S2].")).isEqualTo("Un deux.");
    }
}
