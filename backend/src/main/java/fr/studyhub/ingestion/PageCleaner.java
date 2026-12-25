package fr.studyhub.ingestion;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import fr.studyhub.ingestion.PageLines.Line;

/** Retire les en-têtes et pieds de page : répétés partout, ils gêneraient la recherche et le repérage du plan. */
final class PageCleaner {

    private static final int EDGE = 2;
    private static final int MIN_PAGES = 4;

    private PageCleaner() {
    }

    static List<PageLines> withoutRunningTitles(List<PageLines> pages) {
        Map<String, Integer> seen = new HashMap<>();
        for (PageLines page : pages) {
            Set<String> edges = new HashSet<>();
            for (int index : edges(page.lines())) {
                edges.add(signature(page.lines().get(index)));
            }
            edges.forEach(signature -> seen.merge(signature, 1, Integer::sum));
        }
        int threshold = Math.max(MIN_PAGES, (int) Math.ceil(pages.size() * 0.6));
        return pages.stream().map(page -> {
            Set<Integer> removed = new HashSet<>();
            for (int index : edges(page.lines())) {
                if (seen.get(signature(page.lines().get(index))) >= threshold) {
                    removed.add(index);
                }
            }
            if (removed.isEmpty()) {
                return page;
            }
            List<Line> kept = new ArrayList<>();
            for (int i = 0; i < page.lines().size(); i++) {
                if (!removed.contains(i)) {
                    kept.add(page.lines().get(i));
                }
            }
            return new PageLines(page.number(), kept, page.ocr());
        }).toList();
    }

    /** Positions des premières et des dernières lignes non vides. */
    private static Set<Integer> edges(List<Line> lines) {
        Set<Integer> result = new HashSet<>();
        for (int i = 0, found = 0; i < lines.size() && found < EDGE; i++) {
            if (!lines.get(i).isEmpty()) {
                result.add(i);
                found++;
            }
        }
        for (int i = lines.size() - 1, found = 0; i >= 0 && found < EDGE; i--) {
            if (!lines.get(i).isEmpty()) {
                result.add(i);
                found++;
            }
        }
        return result;
    }

    /** « Page 3 sur 12 » et « Page 4 sur 12 » se ressemblent. */
    private static String signature(Line line) {
        return line.text().replaceAll("\\d+", "#").toLowerCase();
    }
}
