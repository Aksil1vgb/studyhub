package fr.studyhub.exercise;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class SpoilerTest {

    private static final String SECRET = "On compte 6 + 13 = 19 arêtes. Le terme suivant est (n + 1)(n+2)/2.";

    @Test
    void repereUnResultatPasEncoreVu() {
        assertThat(Spoiler.in("Il fallait trouver 19.", SECRET, "Combien d'arêtes ?")).isTrue();
        assertThat(Spoiler.in("Ajoute (n+1)(n + 2)/2 à la somme.", SECRET, "Montre la formule.")).isTrue();
        assertThat(Spoiler.in("La somme vaut 6+13=19.", SECRET, "Combien ?")).isTrue();
    }

    @Test
    void laisseCeQueLaPersonneConnaitDeja() {
        assertThat(Spoiler.in("Ton résultat 18 est faux, revois les 6 sommets.", SECRET, "6 sommets. 18")).isFalse();
        assertThat(Spoiler.in("Vérifie les 2 étapes de la question 1.", SECRET, "Combien ?")).isFalse();
        assertThat(Spoiler.in("Quelle formule relie sommets et arêtes ?", SECRET, "Combien ?")).isFalse();
    }

    @Test
    void repereUnCheminMemeEcritAutrement() {
        String secret = "Le plus court chemin est A → C → B → D → E, de poids 11.";
        assertThat(Spoiler.in("Passe par A, C, B puis D.", secret, "A→B 4, A→C 1")).isTrue();
        assertThat(Spoiler.in("Regarde les arcs A→B et A→C.", secret, "A→B 4, A→C 1")).isFalse();
    }

    @Test
    void repereToutCeQueLaPersonneNaPasEcrit() {
        String visible = "Arcs A→B 4 et A→C 1. Je trouve d(B) = 4 et le chemin A, B, D.";
        assertThat(Spoiler.unseen("Le chemin A-C-B-D est plus court.", visible)).isTrue();
        assertThat(Spoiler.unseen("Il fallait trouver 11.", visible)).isTrue();
        assertThat(Spoiler.unseen("d(B) = 3, et non 4.", visible)).isTrue();
        assertThat(Spoiler.unseen("À la question 3, d(B)=4 est trop grand, et le chemin A→B→D aussi.", visible)).isFalse();
        assertThat(Spoiler.unseen("Revois l'arc A→C, puis les sommets A et B.", visible)).isFalse();
    }

    @Test
    void cacheSeulementCeQuiDevoile() {
        String visible = "Arcs A→B 4 et A→C 1. Je trouve d(B) = 4 et 18 arêtes.";
        assertThat(Spoiler.masked("Question 3 : tu trouves 18 arêtes, il en faut 19.", visible))
                .isEqualTo("Question 3 : tu trouves 18 arêtes, il en faut (à trouver).");
        assertThat(Spoiler.masked("d(B) = 4 est faux, car le chemin A, C, B est plus court.", visible))
                .isEqualTo("d(B) = 4 est faux, car le chemin (à trouver) est plus court.");
        assertThat(Spoiler.masked("Tu ajoutes le mauvais terme, (n + 1)(n+2) convient.", visible))
                .isEqualTo("Tu ajoutes le mauvais terme, (à trouver) convient.");
        assertThat(Spoiler.masked("Revois l'arc A→C.", visible)).isEqualTo("Revois l'arc A→C.");
    }
}
