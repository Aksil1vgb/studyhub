# Détecter le plan et les notions

But : proposer, pas décider. Tout ce qui sort d'ici est relu par l'utilisateur.

## Ordre des méthodes

1. **Signets du PDF** (`document.getDocumentCatalog().getDocumentOutline()`), s'ils existent : c'est le plan voulu par l'auteur.
2. **Règles** sur le texte : numérotation (`Chapitre 2`, `2.1`), taille de police supérieure au corps, ligne courte sans point final.
3. **Modèle local** (`AiTask.GENERATE_CONTENT`) pour classer les passages, page par page ou par petits groupes de pages. Un document entier ne tient pas dans 8192 jetons.

Ces règles ne supposent aucune matière. Un cours de droit a des « articles » et un cours de biologie des « protocoles » : les types restent peu nombreux et généraux.

## Forme attendue

```java
// fichier: backend/src/main/java/fr/studyhub/ingestion/DetectedItem.java
package fr.studyhub.ingestion;

import java.text.Normalizer;

/** quote est une copie littérale du document : c'est elle qui prouve la source. */
public record DetectedItem(Type type, String title, int page, String quote) {

    public enum Type { DEFINITION, PROPERTY, THEOREM, METHOD, EXAMPLE, EXERCISE }

    /** Refuse un élément dont la citation ne figure pas sur la page annoncée. */
    public boolean isGroundedIn(String pageText) {
        var expected = normalize(quote);
        return expected.length() >= 15 && normalize(pageText).contains(expected);
    }

    private static String normalize(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFKC)
                .replaceAll("-\\R", "")
                .replaceAll("\\s+", " ")
                .replace('’', '\'')
                .strip()
                .toLowerCase();
    }
}
```

`isGroundedIn` est le garde-fou principal : un modèle peut reformuler ou inventer une définition, mais il ne peut pas la faire apparaître sur la page. Un élément refusé n'est pas affiché comme venant du cours.

Les exercices des enseignants gardent leur texte **exact**, page comprise. Le modèle repère le début et la fin ; il ne réécrit jamais l'énoncé.

## Récapitulatif d'import

Il affiche des faits : pages lues, pages passées par l'OCR, nombre de sections et d'éléments **détectés**, éléments refusés. Pas de « qualité 95 % » : rien ne la mesure.
