package fr.studyhub.ingestion;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Retrouve dans le document un passage dont un modèle a recopié le début et la fin. Le texte gardé est toujours pris
 * dans le document : un modèle peut se tromper de passage, mais pas en inventer un.
 */
final class PassageLocator {

    private static final int MIN_START = 8;

    private final StringBuilder text = new StringBuilder();
    private final List<int[]> pageStarts = new ArrayList<>();

    /** Texte simplifié pour comparer, et position d'origine de chacun de ses caractères. */
    private final String simple;
    private final int[] origins;

    PassageLocator(List<PageView> pages) {
        for (PageView page : pages) {
            if (!text.isEmpty()) {
                text.append("\n\n");
            }
            pageStarts.add(new int[] {text.length(), page.number()});
            text.append(page.content());
        }
        int[] positions = new int[text.length()];
        this.simple = simplify(text, positions);
        this.origins = positions;
    }

    Optional<PageGroup.Located> find(int page, String start, String end, int maxLength) {
        String from = simplify(start, null).strip();
        String to = simplify(end, null).strip();
        if (from.length() < MIN_START || to.isEmpty()) {
            return Optional.empty();
        }
        int begin = simple.indexOf(from, simplePosition(page));
        if (begin < 0) {
            begin = simple.indexOf(from);
        }
        if (begin < 0) {
            return Optional.empty();
        }
        // La fin peut être le début lui-même, si le passage est court.
        int last = simple.startsWith(to, begin) && to.length() >= from.length() ? begin : simple.indexOf(to, begin);
        if (last < 0) {
            return Optional.empty();
        }
        int first = origins[begin];
        int stop = origins[Math.max(last + to.length(), begin + from.length()) - 1] + 1;
        if (stop - first > maxLength) {
            return Optional.empty();
        }
        return Optional.of(new PageGroup.Located(text.substring(first, stop), pageAt(first), pageAt(stop - 1)));
    }

    static String simplify(CharSequence source, int[] positions) {
        StringBuilder result = new StringBuilder();
        for (int i = 0; i < source.length(); i++) {
            char c = Character.toLowerCase(source.charAt(i));
            if (Character.isWhitespace(c) || c == '\u00A0' || c == '\u202F') {
                if (!result.isEmpty() && result.charAt(result.length() - 1) == ' ') {
                    continue;
                }
                c = ' ';
            } else if (c == '’' || c == '‘') {
                c = '\'';
            }
            if (positions != null) {
                positions[result.length()] = i;
            }
            result.append(c);
        }
        return result.toString();
    }

    private int simplePosition(int page) {
        int offset = pageStarts.stream().filter(p -> p[1] == page).mapToInt(p -> p[0]).findFirst().orElse(0);
        int position = 0;
        while (position < simple.length() && origins[position] < offset) {
            position++;
        }
        return position;
    }

    private int pageAt(int offset) {
        int page = pageStarts.getFirst()[1];
        for (int[] start : pageStarts) {
            if (start[0] > offset) {
                break;
            }
            page = start[1];
        }
        return page;
    }
}
