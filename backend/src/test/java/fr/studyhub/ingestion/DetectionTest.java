package fr.studyhub.ingestion;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.ArrayList;
import java.util.List;

import org.apache.pdfbox.Loader;
import org.junit.jupiter.api.Test;

/** Lecture d'un PDF, plan et passages, sans base de données ni programme extérieur. */
class DetectionTest {

    private static List<PageLines> read(String... pages) throws Exception {
        List<PageLines> result = new ArrayList<>();
        try (var pdf = Loader.loadPDF(TestPdf.of(pages))) {
            var reader = new PdfTextReader();
            for (int i = 1; i <= pages.length; i++) {
                result.add(reader.read(pdf, i));
            }
        }
        return result;
    }

    private static List<DetectedItem> items(List<PageLines> pages) {
        return ItemDetector.detect(pages, OutlineDetector.detect(pages));
    }

    @Test
    void reconnaitLesTitresNumerotesEtLeurNiveau() throws Exception {
        var pages = read("""
                # Systèmes d'exploitation
                ## 1 Les processus
                Le noyau garde une fiche pour chaque processus, avec son état et ses registres.
                ## 1.1 États d'un processus
                Un processus est prêt, élu ou bloqué. 2 processus peuvent attendre le même disque.
                1. Donner l'état du processus après un appel bloquant
                """, """
                ## 2 La mémoire
                La mémoire est découpée en cadres de même taille, numérotés à partir de zéro.
                """);
        assertThat(OutlineDetector.detect(pages)).containsExactly(new Section(1, "1 Les processus", 1),
                new Section(2, "1.1 États d'un processus", 1), new Section(1, "2 La mémoire", 2));
    }

    @Test
    void reconnaitLesTitresSansNumeroALeurTaille() throws Exception {
        var pages = read("""
                # Le droit des contrats
                Un contrat est un accord de volontés entre deux ou plusieurs personnes.
                ## La formation du contrat
                Le contrat se forme par la rencontre d'une offre et d'une acceptation.
                """, """
                # Le droit des contrats
                La suite du même chapitre reprend le titre sur la page suivante du polycopié.
                """);
        assertThat(OutlineDetector.detect(pages)).containsExactly(new Section(1, "Le droit des contrats", 1),
                new Section(2, "La formation du contrat", 1), new Section(1, "Le droit des contrats", 2));
    }

    @Test
    void reconnaitLesIntitulesQuiFinissentParUnAccent() throws Exception {
        var pages = read("""
                Propriété 1. Un processus attend au plus un tour complet avant d'être élu.
                Exemple 1. Trois processus attendent leur tour pendant que le premier garde
                le processeur, puis chacun est servi.
                Corrigé 1. Ce texte ne fait pas partie de l'exemple qui le précède.
                """);
        assertThat(items(pages)).extracting(DetectedItem::type).containsExactly(ItemType.PROPERTY, ItemType.EXAMPLE);
        assertThat(items(pages).getLast().title()).endsWith("garde…");
        assertThat(items(pages).getLast().content()).doesNotContain("Corrigé");
    }

    @Test
    void prolongeUnePhraseCoupeeParUneLigneVide() {
        var page = PageLines.ofText(1, """
                Définition : une page est un bloc de mémoire de taille fixe,

                et un cadre peut la recevoir.

                Un autre paragraphe commence ici.
                """, true);
        assertThat(ItemDetector.detect(List.of(page), List.of())).singleElement()
                .satisfies(i -> assertThat(i.content()).endsWith("la recevoir."));
    }

    @Test
    void ignoreLeSommaireEtLesPhrases() throws Exception {
        var pages = read("""
                Chapitre 1 Introduction . . . . . . . . . . 3
                Chapitre 2 Automates . . . . . . . . . . . . 9
                Chapitre 2 Automates
                1.2 des mots sont lus de gauche à droite par la machine
                """);
        assertThat(OutlineDetector.detect(pages)).containsExactly(new Section(1, "Chapitre 2 Automates", 1));
    }

    @Test
    void lisLePlanDUnFichierMarkdown() {
        var page = PageLines.ofText(1, "# Cours\ntexte\n```sh\n# commentaire\n```\n### Partie #\n", false);
        assertThat(OutlineDetector.markdown(page)).containsExactly(new Section(1, "Cours", 1), new Section(3, "Partie", 1));
    }

    @Test
    void repereLesPassagesAnnoncesParLeurIntitule() throws Exception {
        var found = items(read("""
                Définition 2.1 (Automate fini). Un automate fini est un quintuplet formé d'états,
                d'un alphabet, d'une fonction de transition, d'un état initial et d'états finaux.

                Ce paragraphe commente la définition sans en faire partie.
                Théorème : tout langage reconnu par un automate est rationnel, et réciproquement.
                Preuve. Par récurrence sur la longueur du mot.
                Exemple de phrase qui n'annonce rien du tout dans ce cours de langages.
                Les exercices de cette page sont corrigés en séance avec toute la classe.
                """));
        assertThat(found).extracting(DetectedItem::type, DetectedItem::title).containsExactly(
                tuple(ItemType.DEFINITION, "Définition 2.1 : Automate fini"),
                tuple(ItemType.THEOREM,
                        "Théorème : tout langage reconnu par un automate est rationnel, et réciproquement."));
        assertThat(found.getFirst().content()).endsWith("d'états finaux.");
    }

    @Test
    void gardeUnEnonceSurPlusieursPagesEtPlusieursParagraphes() throws Exception {
        var found = items(read("""
                Exercice 1 (Tri)
                On considère le tableau suivant, rempli avec des entiers positifs.

                1. Trier ce tableau par insertion.
                """, """
                2. Compter les comparaisons effectuées.

                Exercice 2
                Écrire une fonction récursive qui calcule la hauteur d'un arbre binaire.
                """));
        assertThat(found).extracting(DetectedItem::title, DetectedItem::pageStart, DetectedItem::pageEnd)
                .containsExactly(tuple("Exercice 1 : Tri", 1, 2), tuple("Exercice 2", 2, 2));
        assertThat(found.getFirst().content()).contains("Trier ce tableau", "Compter les comparaisons");
    }

    @Test
    void retireLesEnTetesRepetesMaisPasLeTexte() throws Exception {
        String[] texts = {"Alpha", "Bravo", "Charlie", "Delta", "Echo"};
        String[] pages = new String[5];
        for (int i = 0; i < 5; i++) {
            pages[i] = "Université, L3 informatique\n\n" + texts[i] + " est le contenu propre à cette page.\n"
                    + texts[i] + " continue ici.\n\nPage " + (i + 1) + " sur 5\n";
        }
        var clean = PageCleaner.withoutRunningTitles(read(pages));
        assertThat(clean.get(2).text()).isEqualTo("Charlie est le contenu propre à cette page.\nCharlie continue ici.");
    }

    @Test
    void repareLesAccentsEtLigaturesSansToucherAuxExposants() {
        assertThat(PdfTextReader.clean("d´efinition \uFB01nie : x² ≤ 2ⁿ")).isEqualTo("définition finie : x² ≤ 2ⁿ");
        assertThat(PdfTextReader.clean("`a la fronti`ere")).isEqualTo("à la frontière");
        assertThat(PdfTextReader.clean("echo `date` a\u0000b")).isEqualTo("echo `date` ab");
    }

    @Test
    void retrouveUnPassageSansJamaisReprendreLeTexteDuModele() {
        var locator = new PassageLocator(List.of(new PageView(4, "Avant. Un  graphe est\nun ensemble de sommets", false, false),
                new PageView(5, "reliés par des arêtes. Après.", false, false)));
        var found = locator.find(4, "un graphe est un ensemble", "par des arêtes.", 1000).orElseThrow();
        assertThat(found.content()).isEqualTo("Un  graphe est\nun ensemble de sommets\n\nreliés par des arêtes.");
        assertThat(found.pageStart()).isEqualTo(4);
        assertThat(found.pageEnd()).isEqualTo(5);
        assertThat(locator.find(4, "Un graphe est une structure", "arêtes.", 1000)).isEmpty();
        assertThat(locator.find(4, "Un graphe est un ensemble", "inventé", 1000)).isEmpty();
    }
}
