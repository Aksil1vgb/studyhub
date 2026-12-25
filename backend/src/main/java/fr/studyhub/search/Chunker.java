package fr.studyhub.search;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

import fr.studyhub.ingestion.PageView;
import fr.studyhub.ingestion.Section;

/**
 * Découpe un document en passages assez courts pour être précis, assez longs pour être compris seuls.
 * Coupe de préférence à la fin d'une page, pour citer la bonne, puis avant un titre, entre deux paragraphes, deux
 * phrases ou deux mots.
 */
final class Chunker {

    /** {@code section} : chapitre et sous-chapitres, vide si le document n'a pas de plan. */
    record Chunk(int pageStart, int pageEnd, String section, String content) {
    }

    static final int MAX_CHARACTERS = 1800;
    /** En dessous, un passage ne se comprend pas seul : il continue sur la page ou la partie suivante. */
    private static final int MIN_CHARACTERS = 400;
    private static final int OVERLAP = 200;
    /** Au-delà, « pages 3 à 12 » n'aiderait pas à retrouver le passage dans des diapositives. */
    private static final int MAX_PAGES = 3;

    /** Position dans le texte assemblé. */
    private record PageStart(int offset, int number) {
    }

    private record Heading(int offset, String path) {
    }

    private final StringBuilder text = new StringBuilder();
    private final List<PageStart> pages = new ArrayList<>();
    private final List<Heading> headings = new ArrayList<>();

    private Chunker() {
    }

    static List<Chunk> split(List<PageView> pages, List<Section> sections) {
        Chunker chunker = new Chunker();
        chunker.assemble(pages, sections);
        return chunker.split();
    }

    private void assemble(List<PageView> content, List<Section> sections) {
        String[] path = new String[4];
        for (PageView page : content) {
            if (!page.content().isBlank()) {
                if (!text.isEmpty()) {
                    text.append("\n\n");
                }
                pages.add(new PageStart(text.length(), page.number()));
                text.append(page.content().strip());
            }
            int from = pages.isEmpty() ? 0 : pages.getLast().offset();
            for (Section section : sections) {
                if (section.page() != page.number()) {
                    continue;
                }
                path[section.level() - 1] = section.title();
                Arrays.fill(path, section.level(), path.length, null);
                // Un titre corrigé à la main n'est plus dans le texte : il commence alors avec sa page.
                int found = text.indexOf(section.title(), from);
                from = found < 0 ? from : found;
                headings.add(new Heading(from, Arrays.stream(path).filter(Objects::nonNull).collect(Collectors.joining(" › "))));
            }
        }
    }

    private List<Chunk> split() {
        List<Chunk> chunks = new ArrayList<>();
        int start = 0;
        while (start < text.length()) {
            int limit = Math.min(start + MAX_CHARACTERS, pageLimit(start));
            int boundary = boundary(start + MIN_CHARACTERS, limit);
            boolean clean = boundary > 0 || limit < start + MAX_CHARACTERS;
            int end = boundary > 0 ? boundary : limit == text.length() || clean ? limit : cut(start);
            String content = text.substring(start, end).strip();
            if (!content.isEmpty()) {
                chunks.add(new Chunk(pageAt(start), pageAt(end - 1), sectionAt(start), content));
            }
            // Le recouvrement garde entière une phrase coupée. Inutile avant un titre ou une nouvelle page.
            start = clean ? end : wordStart(end - OVERLAP, end);
        }
        return chunks;
    }

    /** Début de la première page de trop, ou fin du texte. */
    private int pageLimit(int start) {
        int first = 0;
        while (first + 1 < pages.size() && pages.get(first + 1).offset() <= start) {
            first++;
        }
        return first + MAX_PAGES < pages.size() ? pages.get(first + MAX_PAGES).offset() : text.length();
    }

    /** Première page commencée entre ces deux positions, sinon dernier titre, sinon 0. */
    private int boundary(int from, int to) {
        return pages.stream().mapToInt(PageStart::offset).filter(o -> o >= from && o < to).findFirst().orElseGet(
                () -> headings.stream().mapToInt(Heading::offset).filter(o -> o >= from && o < to).max().orElse(0));
    }

    private int cut(int start) {
        String window = text.substring(start, start + MAX_CHARACTERS);
        for (String separator : List.of("\n\n", ".\n", ". ", "\n", " ")) {
            int index = window.lastIndexOf(separator);
            if (index >= MAX_CHARACTERS / 2) {
                return start + index + separator.length();
            }
        }
        return start + MAX_CHARACTERS;
    }

    private int wordStart(int from, int limit) {
        for (int i = from; i < limit; i++) {
            if (Character.isWhitespace(text.charAt(i))) {
                return i + 1;
            }
        }
        return limit;
    }

    private int pageAt(int offset) {
        return pages.stream().filter(p -> p.offset() <= offset).reduce((a, b) -> b).orElseThrow().number();
    }

    private String sectionAt(int offset) {
        return headings.stream().filter(h -> h.offset() <= offset).reduce((a, b) -> b).map(Heading::path).orElse("");
    }
}
