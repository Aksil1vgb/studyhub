package fr.studyhub.sorting;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import fr.studyhub.ai.ModelText;

/** Matières, chapitres et cours connus : ceux de StudyHub, puis ceux déjà proposés pour les fichiers précédents. */
final class Places {

    /** Au-delà, une liste laisserait trop peu de place au fichier dans la mémoire du modèle. */
    private static final int MAX_LIST = 8000;

    /** Nom d'une feuille, pas d'un cours : « TD 3 », « Examen 2024 », « Correction du TP n° 2 ». */
    private static final Pattern SHEET = Pattern.compile("(?:(?:td|tp|cm|cours|chapitre|partie|examen|exam|controle|continu|partiel|terminal"
            + "|session|feuille|fiche|serie|annales?|sujet|corriges?|corrections?|solutions?|exercices?|travaux|diriges|pratiques"
            + "|de|du|des|et|la|le|n|no|numero|\\d+)(?: |$))+");

    /** Mots présents dans des noms d'enseignements sans rapport entre eux. */
    private static final Set<String> COMMON = Set.of("introduction", "initiation", "bases", "outils", "methodes", "methodologie", "theorie",
            "principes", "elements", "science", "sciences", "etude", "etudes", "analyse", "generale", "general", "avancee", "avance", "appliquee",
            "appliquees", "informatique", "informatiques", "mathematiques", "pour", "dans", "avec", "travaux", "pratique", "pratiques", "projet");

    record Subject(String name, Map<String, String> chapters, Map<String, Course> courses) {

        /** Vide si ce numéro n'est pas dans {@link #prompt()}. */
        Optional<Course> course(int number) {
            return at(new ArrayList<>(courses.values()), number);
        }

        String prompt() {
            return list(courses.values().stream().map(c -> c.chapter().isEmpty() ? c.title() : c.title() + " (chapitre : " + c.chapter() + ")")
                    .toList(), "Aucun cours pour l'instant.");
        }
    }

    record Course(String title, String chapter) {
    }

    private final Map<String, Subject> subjects = new LinkedHashMap<>();

    /** {@code chapter} et {@code course} peuvent être vides. */
    void add(String subject, String chapter, String course) {
        Subject known = subjects.computeIfAbsent(key(subject), k -> new Subject(subject, new LinkedHashMap<>(), new LinkedHashMap<>()));
        if (!chapter.isEmpty()) {
            known.chapters().putIfAbsent(key(chapter), chapter);
        }
        if (!course.isEmpty()) {
            known.courses().putIfAbsent(key(course), new Course(course, chapter));
        }
    }

    /** Matière de ce numéro, sinon celle qui porte ce nom ou dont c'est un chapitre, sinon une nouvelle, sans cours. */
    Subject subject(int number, String name) {
        String key = key(name);
        return at(new ArrayList<>(subjects.values()), number).or(() -> Optional.ofNullable(subjects.get(key)))
                .or(() -> subjects.values().stream().filter(s -> s.chapters().containsKey(key)).findFirst())
                .orElseGet(() -> new Subject(name, new LinkedHashMap<>(), new LinkedHashMap<>()));
    }

    /** Matière qui porte ce nom, sinon une nouvelle. Un nom choisi par la personne n'est jamais pris pour un chapitre. */
    Subject named(String name) {
        return subjects.getOrDefault(key(name), new Subject(name, new LinkedHashMap<>(), new LinkedHashMap<>()));
    }

    /** Vrai si le nom et la discipline ont un mot de fond en commun, comme « Réseaux » et « Réseaux informatiques ». */
    static boolean alike(Subject subject, String discipline) {
        return !Collections.disjoint(roots(subject.name()), roots(discipline));
    }

    /** Début des mots, pour réunir « programmation » et « programmer ». */
    private static Set<String> roots(String text) {
        return Arrays.stream(key(text).split(" ")).filter(word -> word.length() > 3 && !COMMON.contains(word))
                .map(word -> word.substring(0, Math.min(6, word.length()))).collect(Collectors.toSet());
    }

    boolean has(Subject subject) {
        return subjects.containsKey(key(subject.name()));
    }

    /** Cours de ce numéro, sinon celui qui porte ce titre, sinon un nouveau. Titre vide si aucun titre n'est utilisable. */
    static Course course(Subject subject, int number, String title, String chapter) {
        return subject.course(number).or(() -> Optional.ofNullable(subject.courses().get(key(title)))).orElseGet(() -> {
            String known = subject.chapters().getOrDefault(key(chapter), chapter);
            boolean vague = SHEET.matcher(key(title)).matches() || key(title).equals(key(subject.name()));
            return new Course(vague ? "" : title, key(known).equals(key(subject.name())) || SHEET.matcher(key(known)).matches() ? "" : known);
        });
    }

    String prompt() {
        String detailed = list(subjects.values().stream().map(s -> s.chapters().isEmpty() ? s.name()
                : s.name() + " (chapitres : " + String.join(", ", s.chapters().values()) + ")").toList(), "Aucune matière pour l'instant.");
        return detailed.length() < MAX_LIST ? detailed
                : list(subjects.values().stream().map(Subject::name).toList(), "");
    }

    private static String list(List<String> lines, String none) {
        StringBuilder text = new StringBuilder(lines.isEmpty() ? none : "");
        for (int i = 0; i < lines.size() && text.length() < MAX_LIST; i++) {
            text.append(i + 1).append(". ").append(ModelText.harmless(lines.get(i)).replaceAll("\\s+", " ")).append('\n');
        }
        return text.toString().strip();
    }

    private static <T> Optional<T> at(List<T> list, int number) {
        return number < 1 || number > list.size() ? Optional.empty() : Optional.of(list.get(number - 1));
    }

    static String key(String text) {
        return ModelText.plain(Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", ""));
    }
}
