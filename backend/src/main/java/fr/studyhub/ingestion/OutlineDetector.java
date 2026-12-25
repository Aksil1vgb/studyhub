package fr.studyhub.ingestion;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import fr.studyhub.ingestion.PageLines.Line;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineNode;

/** Propose le plan d'un document. L'utilisateur le relit : mieux vaut manquer un titre que d'en inventer beaucoup. */
final class OutlineDetector {

    static final int MAX_LEVEL = 4;
    private static final int MAX_SECTIONS = 500;
    private static final int MAX_LENGTH = 120;
    /** Un titre est écrit au moins 15 % plus grand que le texte courant. */
    private static final float LARGER = 1.15f;

    private static final Pattern CHAPTER = Pattern.compile(
            "(?iu)(chapitre|chapter|partie|leçon|module|annexe|appendix)\\s+([\\divxlc]+|[a-z])\\b.*");
    private static final Pattern NUMBERED = Pattern.compile("(\\d{1,2}(?:\\.\\d{1,2}){0,3})\\.?\\)?\\s+(\\p{L}.*)");
    private static final Pattern MARKDOWN = Pattern.compile("(#{1,6})\\s+(.+?)\\s*#*");
    private static final Pattern CONTENTS_LINE = Pattern.compile(".*(\\.\\s?){4,}\\s*\\d*");

    private record Candidate(String title, int page, float size, int depth, boolean chapter) {
    }

    private OutlineDetector() {
    }

    /** Signets du PDF : le plan voulu par l'auteur. */
    static List<Section> bookmarks(PDDocument document) throws IOException {
        var outline = document.getDocumentCatalog().getDocumentOutline();
        List<Section> sections = new ArrayList<>();
        if (outline != null) {
            collect(document, outline, 1, sections);
        }
        return sections;
    }

    private static void collect(PDDocument document, PDOutlineNode node, int level, List<Section> sections)
            throws IOException {
        for (PDOutlineItem item : node.children()) {
            if (sections.size() >= MAX_SECTIONS) {
                return;
            }
            String title = item.getTitle() == null ? "" : PdfTextReader.clean(item.getTitle());
            var page = item.findDestinationPage(document);
            int number = page == null ? 0 : document.getPages().indexOf(page) + 1;
            if (!title.isEmpty() && number > 0) {
                sections.add(section(level, title, number));
            }
            collect(document, item, Math.min(level + 1, MAX_LEVEL), sections);
        }
    }

    /** Titres d'un fichier Markdown, en ignorant les blocs de code. */
    static List<Section> markdown(PageLines page) {
        List<Section> sections = new ArrayList<>();
        boolean code = false;
        for (Line line : page.lines()) {
            if (line.text().startsWith("```") || line.text().startsWith("~~~")) {
                code = !code;
            }
            Matcher heading = MARKDOWN.matcher(line.text());
            if (!code && heading.matches() && sections.size() < MAX_SECTIONS) {
                sections.add(section(Math.min(heading.group(1).length(), MAX_LEVEL), heading.group(2), page.number()));
            }
        }
        return sections;
    }

    /** Titres reconnus à leur numérotation et à la taille des caractères. */
    static List<Section> detect(List<PageLines> pages) {
        float body = bodySize(pages);
        List<Candidate> found = new ArrayList<>();
        for (PageLines page : pages) {
            Line previous = Line.EMPTY;
            for (Line line : page.lines()) {
                Candidate last = found.isEmpty() ? null : found.getLast();
                Candidate candidate = candidate(line, page.number(), body);
                boolean continues = candidate != null && last != null && last.page() == page.number()
                        && candidate.depth() == 0 && !candidate.chapter() && !previous.isEmpty()
                        && previous.size() == line.size() && last.title().endsWith(previous.text())
                        && last.title().length() + line.text().length() < 2 * MAX_LENGTH;
                if (continues) {
                    // Titre écrit sur deux lignes.
                    found.set(found.size() - 1, new Candidate(last.title() + " " + candidate.title(), last.page(),
                            last.size(), last.depth(), last.chapter()));
                } else if (candidate != null && (last == null || !last.title().equalsIgnoreCase(candidate.title()))) {
                    found.add(candidate);
                }
                previous = line;
            }
        }
        return levels(found);
    }

    private static Candidate candidate(Line line, int page, float body) {
        String text = line.text().strip();
        long letters = text.codePoints().filter(Character::isLetter).count();
        if (text.length() < 3 || text.length() > MAX_LENGTH || letters < 3 || letters * 2 < text.length()
                || CONTENTS_LINE.matcher(text).matches() || ItemDetector.startsItem(text)) {
            return null;
        }
        boolean sentence = text.matches(".*[.;,:]") && !text.matches("(?i).*\\betc\\.");
        boolean larger = body > 0 && line.size() >= body * LARGER;
        if (CHAPTER.matcher(text).matches() && !sentence) {
            return new Candidate(text, page, line.size(), 0, true);
        }
        Matcher numbered = NUMBERED.matcher(text);
        if (numbered.matches() && !sentence) {
            int depth = numbered.group(1).split("\\.").length;
            boolean capital = Character.isUpperCase(numbered.group(2).codePointAt(0));
            // Sans taille connue (texte brut, page scannée), « 1. » annonce plus souvent une question qu'un titre.
            if (larger || line.bold() || depth > 1 && capital) {
                return new Candidate(text, page, line.size(), depth, false);
            }
            return null;
        }
        return larger && !sentence ? new Candidate(text, page, line.size(), 0, false) : null;
    }

    private static List<Section> levels(List<Candidate> found) {
        boolean chapters = found.stream().anyMatch(Candidate::chapter);
        int minDepth = found.stream().mapToInt(Candidate::depth).filter(depth -> depth > 0).min().orElse(0);
        // « Chapitre 2 » suivi de « 1 Introduction » : la numérotation repart sous le chapitre.
        int shift = chapters ? (minDepth == 1 ? 1 : 0) : 1 - Math.max(minDepth, 1);
        Map<Float, Integer> levelOfSize = new HashMap<>();
        float largestNumbered = 0;
        for (Candidate c : found) {
            if (c.depth() > 0 && c.size() > 0) {
                levelOfSize.merge(c.size(), c.depth() + shift, Math::min);
                largestNumbered = Math.max(largestNumbered, c.size());
            }
        }
        boolean numbering = !levelOfSize.isEmpty();
        if (!numbering) {
            List<Float> sizes = found.stream().filter(c -> !c.chapter()).map(Candidate::size).distinct()
                    .sorted(Comparator.reverseOrder()).toList();
            for (int i = 0; i < sizes.size(); i++) {
                levelOfSize.put(sizes.get(i), i + (chapters ? 2 : 1));
            }
        }
        List<Section> sections = new ArrayList<>();
        int previous = 0;
        for (Candidate c : found) {
            Integer level = c.chapter() ? Integer.valueOf(1)
                    : c.depth() > 0 ? Integer.valueOf(c.depth() + shift) : levelOfSize.get(c.size());
            // Dans un document numéroté, un grand texte sans numéro est le plus souvent le titre du document.
            if (level == null || sections.size() >= MAX_SECTIONS || numbering && !c.chapter() && c.depth() == 0
                    && c.size() > largestNumbered) {
                continue;
            }
            int kept = Math.min(Math.min(Math.max(level, 1), previous + 1), MAX_LEVEL);
            sections.add(section(kept, c.title(), c.page()));
            previous = kept;
        }
        return sections;
    }

    /** Taille la plus fréquente, pondérée par la longueur du texte. */
    private static float bodySize(List<PageLines> pages) {
        Map<Float, Integer> weights = new HashMap<>();
        for (PageLines page : pages) {
            for (Line line : page.lines()) {
                if (line.size() > 0) {
                    weights.merge(line.size(), line.text().length(), Integer::sum);
                }
            }
        }
        return weights.entrySet().stream().max(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse(0f);
    }

    private static Section section(int level, String title, int page) {
        return new Section(level, title.length() <= 300 ? title : title.substring(0, 299) + "…", page);
    }
}
