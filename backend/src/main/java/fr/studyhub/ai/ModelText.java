package fr.studyhub.ai;

import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Texte échangé avec un modèle. */
public final class ModelText {

    /** Une barre oblique et ce qu'elle annonce dans du JSON. Le groupe est un mot, valide ou non. */
    private static final Pattern ESCAPE = Pattern.compile("\\\\(?:[\\\\\"/]|u\\p{XDigit}{4}|(\\p{Alpha}+))");
    /** Commandes LaTeX qui commencent comme une fin de ligne ou une tabulation. */
    private static final Set<String> COMMANDS = Set.of("frac", "forall", "beta", "bar", "binom", "begin", "bigcup", "bigcap",
            "to", "times", "theta", "tau", "text", "tilde", "tan", "rho", "right", "rightarrow", "rangle", "rfloor", "neq", "neg",
            "nabla", "notin");

    private ModelText() {
    }

    /** Un document ne doit pas pouvoir fermer sa balise et se faire passer pour une consigne. */
    public static String harmless(String text) {
        return text.replace("<", "‹").replace(">", "›");
    }

    /** Une commande LaTeX écrite avec une seule barre dans du JSON deviendrait un caractère invisible, ou le rendrait illisible. */
    static String keepLatex(String json) {
        return ESCAPE.matcher(json).replaceAll(escape -> {
            String word = escape.group(1);
            boolean valid = word == null || "bfnrt".indexOf(word.charAt(0)) >= 0 && !COMMANDS.contains(word);
            return Matcher.quoteReplacement((valid ? "" : "\\") + escape.group());
        });
    }

    /** Texte écrit par un modèle, prêt à enregistrer. Vide s'il manque. */
    public static String clean(String text) {
        // PostgreSQL refuse le caractère NUL dans un texte.
        return text == null ? "" : text.replace("\0", "").replace("‹", "<").replace("›", ">").strip();
    }

    /** Lettres et chiffres seulement, pour reconnaître deux textes presque identiques. */
    public static String plain(String text) {
        return text.toLowerCase().replaceAll("[^\\p{L}\\p{N}]+", " ").strip();
    }
}
