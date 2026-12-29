package fr.studyhub.quiz;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Énoncé d'une question : une phrase, puis le code ou les données dont elle parle, entre deux lignes {@code ```}. */
final class Statement {

    private static final String FENCE = "```";
    private static final Pattern FENCE_LINE = Pattern.compile("(?m)^\\s*```.*$\\R?");
    private static final Pattern FENCED = Pattern.compile("(?ms)^```.*?^```[ \\t]*$");

    private static final String THINGS = "(?:codes?|programmes?|extraits?|classes?|interfaces?|méthodes?|fonctions?|algorithmes?|"
            + "instructions?|déclarations?|expressions?|requêtes?|tableaux?|tables?|matrices?|figures?|schémas?|diagrammes?|images?|"
            + "graphes?|arbres?|automates?|grammaires?|exemples?)";
    /** « Le code suivant », « ce programme », « la figure 3 » : la question montre quelque chose. */
    private static final Pattern SHOWN = Pattern.compile(
            "\\b" + THINGS + "\\s+(?:\\p{L}+\\s+)?(?:suivante?s?|ci-dessous|ci-dessus|ci-contre|précédente?s?)\\b"
                    + "|\\b(?:ce|cet)\\s+(?:code|programme|extrait)\\b"
                    + "|\\b(?:figure|schéma|diagramme|listing|exemple)\\s+\\d+\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE | Pattern.UNICODE_CHARACTER_CLASS);
    /** Signes qui montrent que la chose annoncée est écrite dans la phrase : « l'expression suivante : a + b ». */
    private static final Pattern WRITTEN = Pattern.compile("[:{;`\\n]\\s*\\S");

    private Statement() {
    }

    static String of(String question, String code) {
        return code.isBlank() || question.contains(FENCE) ? question : question + "\n\n" + FENCE + "\n" + code + "\n" + FENCE;
    }

    /** Un modèle entoure parfois lui-même le code. */
    static String unfenced(String code) {
        return FENCE_LINE.matcher(code).replaceAll("").stripTrailing();
    }

    static String withoutCode(String statement) {
        return FENCED.matcher(statement).replaceAll("").strip();
    }

    /** Vrai si la question parle d'un code, d'un tableau ou d'une figure qu'elle n'écrit pas : personne ne peut y répondre. */
    static boolean incomplete(String statement) {
        if (FENCED.matcher(statement).find()) {
            return false;
        }
        Matcher shown = SHOWN.matcher(statement);
        return shown.find() && !WRITTEN.matcher(statement).find();
    }
}
