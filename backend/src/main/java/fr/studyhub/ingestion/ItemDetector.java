package fr.studyhub.ingestion;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import fr.studyhub.ingestion.PageLines.Line;

/** Repère les passages annoncés par leur intitulé : « Définition 2 », « Exercice 1 (Tri) », « Théorème : ». */
final class ItemDetector {

    private static final Map<ItemType, String> WORDS = Map.of(
            ItemType.DEFINITION, "définitions?|definitions?",
            ItemType.PROPERTY, "propriétés?|proprietes?|propositions?|lemmes?|corollaires?|property|lemma|corollary",
            ItemType.THEOREM, "théorèmes?|theoremes?|theorem",
            ItemType.METHOD, "méthodes?|methodes?|algorithmes?|procédures?|method|algorithm",
            ItemType.EXAMPLE, "exemples?|examples?",
            ItemType.EXERCISE, "exercices?|exercises?|problèmes?|problemes?");

    // Le drapeau U compte les lettres accentuées comme des lettres : sans lui, « Propriété » n'est pas un mot entier.
    private static final Map<ItemType, Pattern> STARTS = WORDS.entrySet().stream().collect(Collectors.toMap(
            Map.Entry::getKey, e -> Pattern.compile("(?iuU)(?:[•▶►■*\\-]\\s*)?(?:\\*\\*|#+\\s+)?(" + e.getValue()
                    + ")\\b\\s*(n°\\s*)?(\\d+(?:[.\\-]\\d+)*)?\\s*(.*)")));

    /** Annonce un autre contenu, sans l'enregistrer. */
    private static final Pattern OTHER = Pattern.compile(
            "(?iuU)(?:[•▶►■*\\-]\\s*)?(?:\\*\\*)?(preuve|démonstration|demonstration|proof|remarques?|solution|correction|corrigé|notations?|rappels?)\\b\\s*\\d*\\s*([:.(–—].*|)");
    private static final Pattern PARENTHESES = Pattern.compile("[(\\[]([^)\\]]{2,120})[)\\]].*");

    private static final int MAX_LENGTH = 2500;
    private static final int MAX_EXERCISE_LENGTH = 12_000;

    private record Start(ItemType type, String title) {
    }

    private record Position(PageLines page, Line line) {
    }

    private ItemDetector() {
    }

    static boolean startsItem(String line) {
        return start(line) != null;
    }

    static List<DetectedItem> detect(List<PageLines> pages, List<Section> sections) {
        Set<String> headings = sections.stream().map(s -> s.page() + " " + s.title()).collect(Collectors.toSet());
        List<Position> all = pages.stream().flatMap(p -> p.lines().stream().map(line -> new Position(p, line))).toList();
        List<DetectedItem> items = new ArrayList<>();
        for (int i = 0; i < all.size(); i++) {
            Start start = start(all.get(i).line().text());
            if (start != null) {
                DetectedItem item = item(start, all, i, headings);
                if (item != null) {
                    items.add(item);
                }
            }
        }
        return items;
    }

    private static DetectedItem item(Start start, List<Position> all, int from, Set<String> headings) {
        boolean exercise = start.type() == ItemType.EXERCISE;
        int firstPage = all.get(from).page().number();
        int length = 0;
        int end = from;
        int words = 0;
        for (int i = from; i < all.size(); i++) {
            Line line = all.get(i).line();
            String text = line.text();
            int page = all.get(i).page().number();
            if (i > from) {
                if (start(text) != null || OTHER.matcher(text.strip()).matches() || headings.contains(page + " " + text)) {
                    break;
                }
                // Un paragraphe isolé termine une définition, pas une liste, une phrase coupée ou l'énoncé d'un exercice.
                boolean newParagraph = all.get(i - 1).line().isEmpty() || page != all.get(i - 1).page().number();
                if (!exercise && newParagraph && words > 5 && !text.isEmpty() && !text.matches("^[•▶►■*\\-–—\\d(\\p{Ll}].*")) {
                    break;
                }
                if (!exercise && page != firstPage && words > 5) {
                    break;
                }
            }
            length += text.length() + 1;
            if (length > (exercise ? MAX_EXERCISE_LENGTH : MAX_LENGTH) && i > from) {
                break;
            }
            if (!text.isEmpty()) {
                end = i;
                words += text.split("\\s+").length;
            }
        }
        // Un intitulé seul, par exemple dans un sommaire, n'est pas un passage.
        if (words <= 5) {
            return null;
        }
        String content = PageLines.join(all.subList(from, end + 1).stream().map(Position::line).toList());
        return new DetectedItem(start.type(), start.title(), content, firstPage, all.get(end).page().number());
    }

    private static Start start(String line) {
        String text = line.strip();
        if (text.matches(".*(\\.\\s?){4,}\\s*\\d*")) {
            return null;
        }
        for (var entry : STARTS.entrySet()) {
            Matcher matcher = entry.getValue().matcher(text);
            if (!matcher.matches() || !Character.isUpperCase(matcher.group(1).codePointAt(0))) {
                continue;
            }
            String number = matcher.group(3);
            String rest = matcher.group(4).replaceFirst("\\*\\*$", "").strip();
            // « Exemple de code », au milieu d'une phrase coupée, n'annonce rien.
            if (number == null && !rest.isEmpty() && !rest.matches("^[:.(\\[–—\\-*].*")) {
                return null;
            }
            return new Start(entry.getKey(), title(matcher.group(1), number, rest));
        }
        return null;
    }

    /** « Définition 2 (Processus). Un programme… » devient « Définition 2 : Processus ». */
    private static String title(String word, String number, String rest) {
        String name = Character.toUpperCase(word.charAt(0)) + word.substring(1).toLowerCase()
                + (number == null ? "" : " " + number);
        Matcher parentheses = PARENTHESES.matcher(rest);
        String topic = parentheses.matches() ? parentheses.group(1) : rest.replaceFirst("^[\\s:.–—\\-*]+", "");
        if (topic.length() > 80) {
            int space = topic.lastIndexOf(' ', 80);
            topic = topic.substring(0, space > 20 ? space : 80) + "…";
        } else if (topic.length() > 50 && Character.isLetterOrDigit(topic.codePointBefore(topic.length()))) {
            topic += "…";
        }
        return topic.isBlank() ? name : name + " : " + topic.strip();
    }
}
