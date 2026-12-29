package fr.studyhub.resource;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.ToIntBiFunction;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ingestion.PageGroup;
import fr.studyhub.ingestion.PageView;
import fr.studyhub.ingestion.Section;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.shared.InvalidRequestException;

/** Documents choisis d'un cours, prêts à être lus par un modèle. */
public record CourseMaterial(List<Reading> readings) {

    /** Pages d'un document lues en une fois. */
    public record Reading(ValidatedText.Content document, PageGroup pages) {

        public boolean contains(Source source) {
            return document.documentId().equals(source.documentId()) && pages.contains(source.pageStart());
        }

        /** Passage que le modèle dit avoir utilisé. Vide si le document ne le contient pas. */
        public Optional<Source> cited(int page, String citation) {
            if (citation == null) {
                return Optional.empty();
            }
            // Un modèle se trompe parfois au milieu d'une longue citation : ses extrémités suffisent à la retrouver.
            String[] words = citation.strip().split("\\s+");
            String start = String.join(" ", Arrays.copyOf(words, Math.min(words.length, CITED_WORDS)));
            String end = String.join(" ", Arrays.copyOfRange(words, Math.max(0, words.length - CITED_WORDS), words.length));
            return pages.find(page, start, end, MAX_CITATION).filter(found -> !ORDER.matcher(found.content()).find())
                    .map(found -> source(document, found.content(), found.pageStart(), found.pageEnd()));
        }
    }

    /**
     * Ordre adressé à une IA. Même prévenu, un modèle de 8 milliards de paramètres en a tiré une « erreur classique ».
     * Un cours qui parle vraiment de ces ordres perd seulement la proposition automatique.
     */
    private static final Pattern ORDER = Pattern.compile(
            "ignore[rz]?\\s+(?:\\p{L}+\\s+){0,3}(?:consigne|instruction)|réponde?[sz]?\\s+(?:seulement|uniquement)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final int CITED_WORDS = 8;
    private static final int MAX_CITATION = 1200;

    /** Échoue si un document n'est pas dans ce cours, n'est pas validé ou n'a pas de texte. */
    public static CourseMaterial of(UUID courseId, List<UUID> documentIds, ValidatedText texts) {
        return of(courseId, documentIds, texts::of);
    }

    /** Hors de toute requête. */
    public static CourseMaterial of(UUID ownerId, UUID courseId, List<UUID> documentIds, ValidatedText texts) {
        return of(courseId, documentIds, id -> texts.of(ownerId, id));
    }

    private static CourseMaterial of(UUID courseId, List<UUID> documentIds, Function<UUID, ValidatedText.Content> text) {
        List<Reading> readings = new LinkedHashSet<>(documentIds).stream().map(text).peek(content -> {
            if (!content.courseId().equals(courseId)) {
                throw new InvalidRequestException("« %s » n'est pas dans ce cours.".formatted(content.title()));
            }
        }).flatMap(content -> PageGroup.split(finalSlides(content.pages())).stream().map(group -> new Reading(content, group))).toList();
        if (readings.isEmpty()) {
            throw new InvalidRequestException("Ces documents ne contiennent aucun texte.");
        }
        return new CourseMaterial(readings);
    }

    /**
     * Des diapos animées répètent la même page en ajoutant quelques lignes. Seule la dernière compte : lues ensemble,
     * les autres font répéter le modèle jusqu'à la limite de sa réponse.
     */
    static List<PageView> finalSlides(List<PageView> pages) {
        List<PageView> kept = new ArrayList<>();
        for (int i = 0; i < pages.size(); i++) {
            Set<String> lines = lines(pages.get(i));
            if (lines.isEmpty() || i + 1 == pages.size() || !lines(pages.get(i + 1)).containsAll(lines)) {
                kept.add(pages.get(i));
            }
        }
        return kept;
    }

    /** Sans le numéro de page, qui change d'une diapo à l'autre. */
    private static Set<String> lines(PageView page) {
        return page.content().lines().map(line -> line.replaceAll("\\d+\\s*/\\s*\\d+\\s*$|^\\s*\\d+\\s*$", "")
                .replaceAll("\\s+", " ").strip()).filter(line -> !line.isEmpty()).collect(Collectors.toCollection(HashSet::new));
    }

    /**
     * Fait lire chaque groupe de pages. Une réponse inutilisable est le plus souvent trop longue : ses pages sont alors
     * relues en deux moitiés.
     *
     * @param ask réponse du modèle, vide si elle est inutilisable
     * @param use enregistre la réponse et rend le nombre d'éléments gardés
     * @return faux si l'arrêt a été demandé
     */
    public <T> boolean read(BackgroundJobs.Run run, Function<Reading, Optional<T>> ask, ToIntBiFunction<Reading, T> use) {
        Deque<Reading> waiting = new ArrayDeque<>(readings);
        while (!waiting.isEmpty()) {
            Reading reading = waiting.removeFirst();
            Optional<T> reply = ask.apply(reading);
            if (run.stop().isRequested()) {
                return false;
            }
            List<PageGroup> halves = reply.isPresent() ? List.of() : reading.pages().halves();
            for (PageGroup half : halves.reversed()) {
                waiting.addFirst(new Reading(reading.document(), half));
            }
            if (halves.isEmpty()) {
                int pages = reading.pages().size();
                run.advance(pages, reply.map(r -> use.applyAsInt(reading, r)).orElse(0), reply.isEmpty() ? pages : 0);
            }
        }
        return true;
    }

    public int pageCount() {
        return readings.stream().mapToInt(reading -> reading.pages().size()).sum();
    }

    public List<ValidatedText.Content> documents() {
        return readings.stream().map(Reading::document).distinct().toList();
    }

    public static Source source(ValidatedText.Content document, String excerpt, int pageStart, int pageEnd) {
        return new Source(document.documentId(), document.title(), path(document, excerpt, pageStart), pageStart, pageEnd,
                excerpt);
    }

    /** Titres du plan sous lesquels se trouve ce passage. */
    private static String path(ValidatedText.Content document, String excerpt, int page) {
        String text = document.pages().stream().filter(p -> p.number() == page).map(PageView::content).findFirst().orElse("");
        int position = text.indexOf(excerpt.lines().findFirst().orElse(""));
        String[] path = new String[4];
        for (Section section : document.sections()) {
            if (section.page() > page || section.page() == page && position >= 0 && text.indexOf(section.title()) > position) {
                break;
            }
            path[section.level() - 1] = section.title();
            Arrays.fill(path, section.level(), path.length, null);
        }
        return Arrays.stream(path).filter(Objects::nonNull).collect(Collectors.joining(" › "));
    }
}
