package fr.studyhub.exercise;

import java.util.Set;
import java.util.regex.MatchResult;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Repère un résultat de la correction dans un texte montré avant elle. Le modèle a pour consigne de ne rien dévoiler,
 * mais un petit modèle l'oublie. Ne voit que les nombres et les formules, pas un résultat dit avec des mots.
 */
final class Spoiler {

    /** Suite sans espace qui contient un signe : « n+1 », « 2×10=20 », « (n+1)(n+2) ». */
    private static final String PART = "[\\p{L}\\p{N}(){}\\[\\]+*/^=<>≤≥×·→−-]*";
    private static final Pattern FORMULA = Pattern.compile(PART + "[+*/^=<>≤≥×·→−]" + PART);
    private static final Pattern NUMBER = Pattern.compile("\\p{Nd}+(?:[.,]\\p{Nd}+)?");
    private static final Pattern SPACES_AROUND_SIGN = Pattern.compile("\\s*([+*/^=<>≤≥×·→−])\\s*");
    /** « A, C, B » et « A-C-B » se lisent comme « A→C→B ». */
    private static final Pattern PATH_SEPARATOR = Pattern.compile(
            "(?<=(?<![\\p{L}\\p{N}])[\\p{L}\\p{N}])\\s*(?:->|[-–—⇒→])\\s*(?=[\\p{L}\\p{N}](?![\\p{L}\\p{N}]))"
                    + "|(?<=(?<![\\p{L}\\p{N}])\\p{L})\\s*,\\s*(?=\\p{L}(?![\\p{L}\\p{N}(]))");
    private static final Pattern PATH = Pattern.compile("[\\p{L}\\p{N}](?:→[\\p{L}\\p{N}]){2,}");
    /** « question 3 » situe une remarque, sans rien dévoiler. */
    private static final Pattern PLACE = Pattern.compile("\\b(?:questions?|étapes?|lignes?|points?)\\s+(?:n[o°]\\s*)?\\p{Nd}+(?:\\s*(?:,|et|à)\\s*\\p{Nd}+)*",
            Pattern.UNICODE_CHARACTER_CLASS);
    /** Ce qui peut dévoiler un résultat, tel que le modèle l'écrit : un lieu à garder, un chemin, une formule ou un nombre. */
    private static final Pattern PIECE = Pattern.compile("(?<place>" + PLACE.pattern() + ")"
            + "|(?<![\\p{L}\\p{N}])[\\p{L}\\p{N}](?:\\s*(?:->|[-–—,⇒→])\\s*[\\p{L}\\p{N}](?![\\p{L}\\p{N}(])){2,}"
            + "|[\\p{L}\\p{N}(){}\\[\\]-]*(?:\\s*[+*/^=<>≤≥×·→−]\\s*[\\p{L}\\p{N}(){}\\[\\]-]+(?:[.,]\\p{Nd}+)?)+"
            + "|" + NUMBER.pattern(), Pattern.UNICODE_CHARACTER_CLASS | Pattern.CASE_INSENSITIVE);
    private static final String MASK = "(à trouver)";
    /** Trop courants pour dévoiler quoi que ce soit : « 2 étapes », « question 1 ». */
    private static final Set<String> COMMON = Set.of("0", "1", "2");

    private Spoiler() {
    }

    /**
     * @param secret  correction pas encore vue
     * @param visible ce que la personne a déjà sous les yeux
     */
    static boolean in(String text, String secret, String visible) {
        Set<String> known = formulas(visible);
        Set<String> hidden = formulas(secret);
        String secretText = joined(secret);
        return formulas(text).stream().anyMatch(formula -> hidden.contains(formula) && !known.contains(formula)
                && !COMMON.contains(formula))
                || PATH.matcher(joined(text)).results().map(MatchResult::group)
                        .anyMatch(path -> secretText.contains(path) && !joined(visible).contains(path));
    }

    /** Vrai si le texte contient un nombre, une formule ou un chemin que la personne n'a pas sous les yeux, juste ou faux. */
    static boolean unseen(String text, String visible) {
        String seen = joined(visible);
        Set<String> known = formulas(visible);
        String said = joined(PLACE.matcher(text.toLowerCase()).replaceAll(""));
        return formulas(said).stream().anyMatch(formula -> !COMMON.contains(formula) && !known.contains(formula)
                && (NUMBER.matcher(formula).matches() || !seen.contains(formula)))
                || PATH.matcher(said).results().anyMatch(path -> !seen.contains(path.group()));
    }

    /** Cache seulement les valeurs, les formules et les chemins que la personne n'a pas sous les yeux. */
    static String masked(String text, String visible) {
        return PIECE.matcher(text).replaceAll(piece -> Matcher.quoteReplacement(
                piece.group("place") == null && unseen(piece.group(), visible) ? MASK : piece.group()));
    }

    private static String joined(String text) {
        return SPACES_AROUND_SIGN.matcher(PATH_SEPARATOR.matcher(text.toLowerCase()).replaceAll("→")).replaceAll("$1");
    }

    private static Set<String> formulas(String text) {
        String joined = joined(text);
        // Les nombres comptent aussi seuls : « 2×10=20 » dévoile 20.
        return Stream.concat(FORMULA.matcher(joined).results(), NUMBER.matcher(joined).results()).map(MatchResult::group)
                .collect(Collectors.toSet());
    }
}
