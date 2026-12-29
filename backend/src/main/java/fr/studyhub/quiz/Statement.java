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
    /**
     * La suite de l'annonce écrit la chose : « l'expression suivante : a + b », « que fait ce code ? int x = 0; ».
     * Un bout de code ailleurs dans la phrase ne suffit pas : « dans le code suivant, que fait a.m(); ? ».
     */
    private static final Pattern WRITTEN = Pattern.compile("(?s)^[^,.?!:;\\n]{0,60}(?:[:\\n]\\s*[^\\s?].*|[?.]\\s*\\S.*[;{}=].*)");
    /** « La classe A », « un objet de type B » : une classe d'exemple, qui n'existe que dans un code. */
    private static final Pattern SAMPLE_CLASS = Pattern.compile(
            "\\b(?:[Ll]a|[Ll]'|[Dd]e|[Uu]n)\\s*(?:classe|interface|type|objet)\\s+(?:de\\s+(?:la\\s+)?(?:type|classe)\\s+)?[A-Z]\\b(?!')",
            Pattern.UNICODE_CHARACTER_CLASS);
    /** La phrase décrit elle-même la classe d'exemple : « si la classe B hérite de A », « soit une classe A abstraite ». */
    private static final Pattern DESCRIBED = Pattern.compile(
            "\\b(?:hérit\\p{L}*|étend\\p{L}*|extends|implément\\p{L}*|implements|redéfini\\p{L}*|déclar\\p{L}*|défini\\p{L}*|contien\\p{L}*|"
                    + "possèd\\p{L}*|sous-classe|(?:une|deux|trois)\\s+(?:classes?|interfaces?))\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE | Pattern.UNICODE_CHARACTER_CLASS);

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
        while (shown.find()) {
            if (!WRITTEN.matcher(statement.substring(shown.end())).find()) {
                return true;
            }
        }
        return SAMPLE_CLASS.matcher(statement).find() && !DESCRIBED.matcher(statement).find() && !statement.contains("{");
    }
}
