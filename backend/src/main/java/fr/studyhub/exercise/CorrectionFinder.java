package fr.studyhub.exercise;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import fr.studyhub.ingestion.PageView;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Source;

/**
 * Retrouve la correction d'un exercice d'après son numéro, sans modèle : dans le même document, après « Correction », ou
 * dans le document de correction qui l'accompagne. Dans le doute, ne rend rien : une correction échangée est pire
 * qu'une correction absente.
 */
final class CorrectionFinder {

    /**
     * Partie d'un document : l'énoncé ou la correction d'un exercice. {@code sheet} : numéro de la feuille annoncée
     * au-dessus (« TD 3 »), nul s'il n'y en a pas.
     */
    private record Part(Integer sheet, String number, boolean correction, StringBuilder text, int pageStart, int[] pageEnd) {
    }

    /** Feuilles réunies dans un document, d'après son titre : « TD 1 à 3 » donne {@code td} et 1, 2, 3. */
    private record Series(String kind, Set<Integer> numbers) {
    }

    private static final String FLAGS = "(?iuU)";
    private static final String BEFORE = "(?:[•▶►■*#\\-]+\\s*)?";
    private static final String CORRECTION = "(?:corrigés?|corrections?|solutions?)";
    private static final String NUMBER = "(?:n°\\s*)?(\\d+(?:[.\\-]\\d+)*)\\b";

    private static final Pattern EXERCISE = Pattern.compile(FLAGS + BEFORE + "(?:exercices?|exercises?|problèmes?)\\s*" + NUMBER + ".*");
    /** « Correction de l'exercice 3 », « Solution 3 ». */
    private static final Pattern NUMBERED_CORRECTION = Pattern.compile(
            FLAGS + BEFORE + CORRECTION + "\\s*(?:(?:de\\s+l['’]|du\\s+)?(?:exercice|problème)\\s*)?" + NUMBER + ".*");
    /** « Correction : » sous un énoncé. */
    private static final Pattern BARE_CORRECTION = Pattern.compile(FLAGS + BEFORE + CORRECTION + "\\s*\\**\\s*(?:[:.(–—\\-].*)?");
    /** Une ligne de sommaire. */
    private static final Pattern SUMMARY_LINE = Pattern.compile(".*(?:\\.\\s?){4,}\\s*\\d*");

    private static final String SHEET = "(td|tp|travaux diriges|travaux pratiques|feuille|fiche|serie)(?: d.exercices)?";
    /** Titre fait seulement d'une sorte de feuille et de ses numéros. */
    private static final Pattern SERIES = Pattern.compile(SHEET + " ?(?:n° ?)?(\\d{1,2}(?: ?(?:,|et|a|au|&|-| ) ?\\d{1,2})*)");
    private static final Pattern RANGE = Pattern.compile("(\\d+) ?(?:a|au|-) ?(\\d+)");
    /** Ligne qui annonce une feuille, suivie ou non de son titre. */
    private static final Pattern SHEET_LINE = Pattern.compile("(?:" + CORRECTION + "\\s+(?:du\\s+)?)?" + SHEET + "\\s*(?:n°\\s*)?(\\d{1,2})\\b(?!\\s*(?:,|et|a|au|&|-)\\s*\\d).{0,80}");

    private static final int MIN_WORDS = 4;

    private CorrectionFinder() {
    }

    /** Numéro annoncé par le titre d'un exercice, vide s'il n'en a pas. */
    static Optional<String> number(String title) {
        Matcher matcher = EXERCISE.matcher(title.strip());
        return matcher.matches() ? Optional.of(matcher.group(1)) : Optional.empty();
    }

    /** {@code separate} : le document ne contient que des corrections. */
    static Optional<Source> find(ValidatedText.Content document, String number, boolean separate) {
        List<Part> parts = parts(document).stream().filter(part -> part.number().equals(number)).toList();
        List<Part> corrections = usable(parts, true);
        if (corrections.isEmpty() && separate) {
            corrections = usable(parts, false);
        }
        // Deux exercices portent ce numéro dans le document : rien ne dit lequel est le bon.
        return corrections.size() != 1 ? Optional.empty() : Optional.of(source(document, corrections.getFirst()));
    }

    /** Vrai si l'un est le document de correction de l'autre, d'après leurs titres : « TD2 » et « TD2 corrigé ». */
    static boolean sameSheet(String title, String correctionTitle) {
        String sheet = sheet(title);
        return !sheet.isEmpty() && sheet.equals(sheet(correctionTitle));
    }

    /** Vrai si les deux documents réunissent des feuilles de même sorte, dont une en commun : « TD 1 à 5 » et « TD 4 et 5, solutions ». */
    static boolean sharesSheet(String title, String correctionTitle) {
        Optional<Series> corrected = series(correctionTitle);
        return series(title).filter(series -> corrected.isPresent() && series.kind().equals(corrected.get().kind())
                && series.numbers().stream().anyMatch(corrected.get().numbers()::contains)).isPresent();
    }

    /**
     * Correction d'un exercice dans des documents qui réunissent plusieurs feuilles, où les numéros recommencent souvent à
     * chaque feuille. {@code page} : celle où l'énoncé commence.
     */
    static Optional<Source> findInSeries(ValidatedText.Content document, String number, int page, List<ValidatedText.Content> corrections) {
        List<Part> statements = parts(document).stream().filter(part -> part.number().equals(number) && !part.correction()).toList();
        List<Part> here = statements.stream().filter(part -> part.pageStart() == page).toList();
        if (here.size() != 1) {
            return Optional.empty();
        }
        Integer sheet = here.getFirst().sheet();
        record Candidate(ValidatedText.Content document, Part part) {
        }
        List<Candidate> all = new ArrayList<>();
        for (ValidatedText.Content correction : corrections) {
            List<Part> parts = parts(correction).stream().filter(part -> part.number().equals(number)).toList();
            List<Part> marked = usable(parts, true);
            (marked.isEmpty() ? usable(parts, false) : marked).forEach(part -> all.add(new Candidate(correction, part)));
        }
        boolean bySheet = sheet != null && all.stream().anyMatch(candidate -> candidate.part().sheet() != null);
        // Sans le numéro de la feuille, celui de l'exercice doit être le seul des deux côtés.
        List<Candidate> right = bySheet ? all.stream().filter(candidate -> sheet.equals(candidate.part().sheet())).toList()
                : statements.size() == 1 ? all : List.of();
        return right.size() != 1 ? Optional.empty() : Optional.of(source(right.getFirst().document(), right.getFirst().part()));
    }

    private static Optional<Series> series(String title) {
        Matcher matcher = SERIES.matcher(bare(title).replaceAll("[^a-z0-9,&°\\-]+", " ").replaceAll("^[ ,\\-]+|[ ,\\-]+$", ""));
        if (!matcher.matches()) {
            return Optional.empty();
        }
        Set<Integer> numbers = new TreeSet<>();
        Pattern.compile("\\d+").matcher(matcher.group(2)).results().forEach(n -> numbers.add(Integer.valueOf(n.group())));
        RANGE.matcher(matcher.group(2)).results().forEach(range -> {
            for (int n = Integer.parseInt(range.group(1)); n <= Integer.parseInt(range.group(2)); n++) {
                numbers.add(n);
            }
        });
        return Optional.of(new Series(matcher.group(1), numbers));
    }

    private static String sheet(String title) {
        return bare(title).replaceAll("[^a-z0-9]+", "");
    }

    /** Sans accents, ni les mots qui distinguent un énoncé de sa correction. */
    private static String bare(String title) {
        return withoutAccents(title)
                .replaceAll("(?<![a-z])(?:corriges?|corrections?|corr|cor|solutions?|sol|enonces?|sujets?)(?![a-z])", "");
    }

    private static String withoutAccents(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase();
    }

    private static List<Part> usable(List<Part> parts, boolean correction) {
        return parts.stream().filter(part -> part.correction() == correction
                && part.text().toString().strip().split("\\s+").length >= MIN_WORDS).toList();
    }

    private static Source source(ValidatedText.Content document, Part part) {
        return CourseMaterial.source(document, part.text().toString().strip(), part.pageStart(), part.pageEnd()[0]);
    }

    private static List<Part> parts(ValidatedText.Content document) {
        List<Part> parts = new ArrayList<>();
        // « TD 3, solutions » : tout le document est la feuille 3.
        Integer sheet = series(document.title()).map(Series::numbers).filter(numbers -> numbers.size() == 1)
                .map(numbers -> numbers.iterator().next()).orElse(null);
        Part current = null;
        for (PageView page : document.pages()) {
            for (String line : page.content().lines().toList()) {
                String text = line.strip();
                Matcher exercise = EXERCISE.matcher(text);
                Matcher numbered = NUMBERED_CORRECTION.matcher(text);
                if (SUMMARY_LINE.matcher(text).matches()) {
                    continue;
                }
                Matcher sheetLine = SHEET_LINE.matcher(withoutAccents(text));
                if (startsUpper(text) && sheetLine.matches() && !Integer.valueOf(sheetLine.group(2)).equals(sheet)) {
                    sheet = Integer.valueOf(sheetLine.group(2));
                    // Le titre de la feuille suivante ne fait pas partie de l'exercice.
                    current = null;
                }
                if (startsUpper(text) && exercise.matches()) {
                    current = add(parts, sheet, exercise.group(1), false, page);
                } else if (startsUpper(text) && numbered.matches()) {
                    current = add(parts, sheet, numbered.group(1), true, page);
                } else if (current != null && !current.correction() && startsUpper(text) && BARE_CORRECTION.matcher(text).matches()) {
                    current = add(parts, sheet, current.number(), true, page);
                }
                if (current != null) {
                    current.text().append(line).append('\n');
                    if (!text.isEmpty()) {
                        current.pageEnd()[0] = page.number();
                    }
                }
            }
        }
        return parts;
    }

    private static Part add(List<Part> parts, Integer sheet, String number, boolean correction, PageView page) {
        Part part = new Part(sheet, number, correction, new StringBuilder(), page.number(), new int[] {page.number()});
        parts.add(part);
        return part;
    }

    /** « exercice 3 » au milieu d'une phrase coupée n'annonce rien. */
    private static boolean startsUpper(String text) {
        return text.codePoints().filter(Character::isLetter).limit(1).anyMatch(Character::isUpperCase);
    }
}
