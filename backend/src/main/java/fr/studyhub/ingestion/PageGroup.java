package fr.studyhub.ingestion;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/** Pages consécutives lues ensemble par un modèle, assez courtes pour qu'il n'oublie rien. */
public final class PageGroup {

    /** Texte exact du document, retrouvé d'après ce qu'un modèle en a recopié. */
    public record Located(String content, int pageStart, int pageEnd) {
    }

    /** Environ 1 700 jetons : un modèle de 8 milliards de paramètres oublie des passages dans un texte plus long. */
    private static final int GROUP_CHARACTERS = 5000;

    private final List<PageView> pages;
    private final PassageLocator locator;

    private PageGroup(List<PageView> pages) {
        this.pages = List.copyOf(pages);
        this.locator = new PassageLocator(pages);
    }

    public int size() {
        return pages.size();
    }

    public boolean contains(int page) {
        return pages.stream().anyMatch(p -> p.number() == page);
    }

    /** Les mêmes pages en deux groupes. Vide s'il n'y en a qu'une. */
    public List<PageGroup> halves() {
        int middle = pages.size() / 2;
        return middle == 0 ? List.of()
                : List.of(new PageGroup(pages.subList(0, middle)), new PageGroup(pages.subList(middle, pages.size())));
    }

    /** Texte à placer dans la demande. Le document ne peut pas y fermer sa balise. */
    public String prompt() {
        StringBuilder prompt = new StringBuilder();
        for (PageView page : pages) {
            prompt.append("<page numero=\"").append(page.number()).append("\">\n")
                    .append(page.content().replace("<", "‹").replace(">", "›")).append("\n</page>\n");
        }
        return prompt.toString();
    }

    /** Vide si le document ne contient pas ce passage : le modèle l'a alors inventé ou mal recopié. */
    public Optional<Located> find(int page, String start, String end, int maxLength) {
        return start == null || end == null ? Optional.empty()
                : locator.find(page, original(start), original(end), maxLength);
    }

    /** Remet les signes que {@link #prompt()} a remplacés. */
    private static String original(String copied) {
        return copied.replace("‹", "<").replace("›", ">");
    }

    /** Pages regroupées sans dépasser la taille voulue. Une page très longue est coupée en plusieurs morceaux. */
    public static List<PageGroup> split(List<PageView> pages) {
        List<PageGroup> groups = new ArrayList<>();
        List<PageView> current = new ArrayList<>();
        int length = 0;
        for (PageView page : pages) {
            for (String part : parts(page.content())) {
                if (!current.isEmpty() && length + part.length() > GROUP_CHARACTERS) {
                    groups.add(new PageGroup(current));
                    current.clear();
                    length = 0;
                }
                current.add(new PageView(page.number(), part, page.ocr(), page.edited()));
                length += part.length();
            }
        }
        if (!current.isEmpty()) {
            groups.add(new PageGroup(current));
        }
        return groups;
    }

    private static List<String> parts(String content) {
        List<String> parts = new ArrayList<>();
        String rest = content.strip();
        while (rest.length() > GROUP_CHARACTERS) {
            int cut = Math.max(rest.lastIndexOf("\n\n", GROUP_CHARACTERS), rest.lastIndexOf(". ", GROUP_CHARACTERS) + 1);
            cut = cut < GROUP_CHARACTERS / 2 ? GROUP_CHARACTERS : cut;
            parts.add(rest.substring(0, cut).strip());
            rest = rest.substring(cut).strip();
        }
        if (!rest.isEmpty()) {
            parts.add(rest);
        }
        return parts;
    }
}
