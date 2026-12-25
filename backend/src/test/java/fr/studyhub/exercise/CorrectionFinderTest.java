package fr.studyhub.exercise;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import fr.studyhub.ingestion.PageView;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.resource.Source;

import org.junit.jupiter.api.Test;

class CorrectionFinderTest {

    @Test
    void litLeNumero() {
        assertThat(CorrectionFinder.number("Exercice 3 : Tri")).contains("3");
        assertThat(CorrectionFinder.number("Exercice n° 2.1")).contains("2.1");
        assertThat(CorrectionFinder.number("Exercice : Tri")).isEmpty();
    }

    @Test
    void trouveLaCorrectionSousLEnonce() {
        var sheet = document("Exercice 1\nCalcule la somme.\nCorrection : la somme vaut bien 12.\nExercice 2\nMontre que n est pair.");
        assertThat(CorrectionFinder.find(sheet, "1", false)).map(Source::excerpt).contains("Correction : la somme vaut bien 12.");
        // Un énoncé n'est jamais pris pour une correction.
        assertThat(CorrectionFinder.find(sheet, "2", false)).isEmpty();
        assertThat(CorrectionFinder.find(sheet, "3", false)).isEmpty();
    }

    @Test
    void trouveLaCorrectionDansUnAutreDocument() {
        var corrections = document("Corrigé du TD 2\nExercice 1\nOn additionne les termes\ndeux à deux.",
                "Le total vaut 12.\nExercice 10\nPar récurrence sur la taille du mot.", "Solution de l'exercice 4 : on pose n = 2k et on conclut.");
        assertThat(CorrectionFinder.find(corrections, "1", true)).hasValueSatisfying(source -> {
            assertThat(source.excerpt()).isEqualTo("Exercice 1\nOn additionne les termes\ndeux à deux.\nLe total vaut 12.");
            assertThat(source.pageStart()).isEqualTo(1);
            assertThat(source.pageEnd()).isEqualTo(2);
        });
        assertThat(CorrectionFinder.find(corrections, "4", true)).map(Source::pageStart).contains(3);
        // Le même texte dans une feuille d'énoncés n'est pas une correction.
        assertThat(CorrectionFinder.find(corrections, "1", false)).isEmpty();
    }

    @Test
    void neChoisitPasEntreDeuxExercicesDeMemeNumero() {
        var corrections = document("Exercice 1\nLa première réponse est douze.\nExercice 1\nLa seconde réponse est treize.");
        assertThat(CorrectionFinder.find(corrections, "1", true)).isEmpty();
        // Un renvoi dans le texte ne coupe pas la correction.
        var reference = document("Exercice 1\nComme dans\nexercice 1 on additionne les termes.");
        assertThat(CorrectionFinder.find(reference, "1", true)).isPresent();
    }

    @Test
    void rapprocheLesTitres() {
        assertThat(CorrectionFinder.sameSheet("TD2", "TD2 corrigé")).isTrue();
        assertThat(CorrectionFinder.sameSheet("TD 2 graphes", "Correction_TD2-Graphes")).isTrue();
        assertThat(CorrectionFinder.sameSheet("td3", "td3_sol")).isTrue();
        assertThat(CorrectionFinder.sameSheet("TD2", "TD3 corrigé")).isFalse();
        assertThat(CorrectionFinder.sameSheet("Solution", "Correction")).isFalse();
        assertThat(CorrectionFinder.sameSheet("Isolation", "Isation")).isFalse();
    }

    @Test
    void reconnaitLesFeuillesReunies() {
        assertThat(CorrectionFinder.sharesSheet("TD 1 à 5, énoncés", "TD 4 et 5, solutions")).isTrue();
        assertThat(CorrectionFinder.sharesSheet("TD 1 à 5, énoncés", "TD 1, 2 et 3, solutions")).isTrue();
        assertThat(CorrectionFinder.sharesSheet("TD 3", "Corrigés TD_1_2_3")).isTrue();
        assertThat(CorrectionFinder.sharesSheet("TD 1-5", "TD 6 corrigé")).isFalse();
        assertThat(CorrectionFinder.sharesSheet("TD 1 à 5", "TP 1 corrigé")).isFalse();
        // Une année n'est pas un numéro de feuille, et un titre qui en dit plus n'est pas une simple série.
        assertThat(CorrectionFinder.sharesSheet("Contrôle 1, 2024", "Contrôle 1, 2025, corrigé")).isFalse();
        assertThat(CorrectionFinder.sharesSheet("TD 1 groupe 2", "TD 2 corrigé")).isFalse();
    }

    @Test
    void trouveLaBonneFeuilleQuandLesNumerosRecommencent() {
        var sheets = titled("TD 1 à 3", "TD 1 : Langages\nExercice 1\nPremier énoncé.\nExercice 2\nDeuxième énoncé.", "TD 2\nExercice 1\nTroisième énoncé.",
                "TD 3\nExercice 1\nQuatrième énoncé.");
        var first = titled("TD 1 et 2, solutions", "Correction du TD 1\nExercice 1\nLa réponse du premier TD.\nTD n° 2\nExercice 1\nLa réponse du deuxième TD.");
        var third = titled("TD 3 corrigé", "Exercice 1\nLa réponse du troisième TD.");
        var corrections = List.of(first, third);
        assertThat(CorrectionFinder.findInSeries(sheets, "1", 1, corrections)).map(Source::excerpt).contains("Exercice 1\nLa réponse du premier TD.");
        assertThat(CorrectionFinder.findInSeries(sheets, "1", 2, corrections)).map(Source::excerpt).contains("Exercice 1\nLa réponse du deuxième TD.");
        assertThat(CorrectionFinder.findInSeries(sheets, "1", 3, corrections)).map(Source::title).contains("TD 3 corrigé");
        assertThat(CorrectionFinder.findInSeries(sheets, "2", 1, corrections)).isEmpty();
    }

    @Test
    void sansNumeroDeFeuilleNeDevinePas() {
        var continued = titled("TD 1 à 2", "Exercice 1\nPremier énoncé.\nExercice 2\nDeuxième énoncé.");
        var restarted = titled("TD 1 à 2", "Exercice 1\nPremier énoncé.", "Exercice 1\nUn autre énoncé.");
        var corrections = List.of(titled("TD 1 à 2, solutions", "Exercice 1\nVoici la réponse attendue."));
        assertThat(CorrectionFinder.findInSeries(continued, "1", 1, corrections)).isPresent();
        assertThat(CorrectionFinder.findInSeries(restarted, "1", 1, corrections)).isEmpty();
    }

    private static ValidatedText.Content document(String... contents) {
        return titled("TD", contents);
    }

    private static ValidatedText.Content titled(String title, String... contents) {
        List<PageView> pages = new ArrayList<>();
        for (String content : contents) {
            pages.add(new PageView(pages.size() + 1, content, false, false));
        }
        return new ValidatedText.Content(UUID.randomUUID(), UUID.randomUUID(), title, pages, List.of(), List.of());
    }
}
