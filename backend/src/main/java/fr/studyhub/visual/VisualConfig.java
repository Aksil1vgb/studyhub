package fr.studyhub.visual;

import java.net.URI;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import com.fasterxml.jackson.annotation.OptBoolean;

import fr.studyhub.shared.InvalidRequestException;

/**
 * Données d'un visuel, écrites par la personne ou proposées par un modèle. Jamais de code : l'interface sait déjà dessiner
 * chaque sorte, et fait elle-même les calculs. Une configuration existe seulement si elle est cohérente.
 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "kind", requireTypeIdForSubtypes = OptBoolean.FALSE)
@JsonSubTypes({
        @JsonSubTypes.Type(value = VisualConfig.Automaton.class, name = "AUTOMATON"),
        @JsonSubTypes.Type(value = VisualConfig.Graph.class, name = "GRAPH"),
        @JsonSubTypes.Type(value = VisualConfig.Scheduling.class, name = "SCHEDULING"),
        @JsonSubTypes.Type(value = VisualConfig.Paging.class, name = "PAGING"),
        @JsonSubTypes.Type(value = VisualConfig.Function.class, name = "FUNCTION"),
        @JsonSubTypes.Type(value = VisualConfig.Grammar.class, name = "GRAMMAR"),
        @JsonSubTypes.Type(value = VisualConfig.Regex.class, name = "REGEX"),
        @JsonSubTypes.Type(value = VisualConfig.Segmentation.class, name = "SEGMENTATION"),
        @JsonSubTypes.Type(value = VisualConfig.Geometry.class, name = "GEOMETRY"),
        @JsonSubTypes.Type(value = VisualConfig.Diagram.class, name = "DIAGRAM"),
        @JsonSubTypes.Type(value = VisualConfig.Video.class, name = "VIDEO")})
sealed interface VisualConfig {

    int MAX_NAME = 20;
    int MAX_LABEL = 80;

    /** Automate fini, déterministe ou non. */
    record Automaton(List<String> states, List<String> initial, List<String> accepting, List<Transition> transitions)
            implements VisualConfig {

        /** {@code symbol} : une seule lettre, ou vide pour ε. */
        record Transition(String from, String symbol, String to) {
        }

        private static final Set<String> EMPTY_WORD = Set.of("", "ε", "epsilon", "eps");

        public Automaton {
            states = names(states, 1, 12, MAX_NAME, "un état");
            Set<String> known = Set.copyOf(states);
            initial = subset(initial, known, "L'état initial");
            accepting = subset(accepting, known, "L'état final");
            require(!initial.isEmpty(), "Indique au moins un état initial.");
            // « a, b » sur une même flèche vaut deux transitions.
            transitions = bounded(transitions, 0, 80, "transitions").stream().flatMap(t -> {
                String from = member(t == null ? null : t.from(), known, "L'état de départ");
                String to = member(t.to(), known, "L'état d'arrivée");
                String symbol = t.symbol() == null ? "" : t.symbol().strip();
                Stream<String> symbols = symbol.length() == 1 ? Stream.of(symbol) : Stream.of(symbol.split("\\s*,\\s*"));
                return symbols.map(s -> EMPTY_WORD.contains(s.toLowerCase()) ? "" : s).map(s -> new Transition(from, s, to));
            }).distinct().toList();
            require(transitions.stream().allMatch(t -> t.symbol().codePointCount(0, t.symbol().length()) <= 1),
                    "Une transition lit une seule lettre à la fois.");
        }

        boolean deterministic() {
            return initial.size() == 1 && transitions.stream().noneMatch(t -> t.symbol().isEmpty())
                    && transitions.stream().map(t -> List.of(t.from(), t.symbol())).distinct().count() == transitions.size();
        }
    }

    /** {@code weight} : nul si l'arête n'a pas de poids. */
    record Graph(List<String> nodes, boolean directed, List<Edge> edges) implements VisualConfig {

        record Edge(String from, String to, Integer weight) {
        }

        public Graph {
            nodes = names(nodes, 1, 16, MAX_NAME, "un sommet");
            Set<String> known = Set.copyOf(nodes);
            edges = bounded(edges, 0, 60, "arêtes").stream().map(e -> new Edge(member(e == null ? null : e.from(), known, "Le sommet"),
                    member(e.to(), known, "Le sommet"), e.weight())).toList();
            require(edges.stream().allMatch(e -> e.weight() == null || Math.abs(e.weight()) <= 9999),
                    "Un poids est un entier entre −9999 et 9999.");
            require(edges.stream().allMatch(e -> e.weight() == null) || edges.stream().noneMatch(e -> e.weight() == null),
                    "Donne un poids à toutes les arêtes, ou à aucune.");
            Set<Set<String>> pairs = new HashSet<>();
            Set<List<String>> arcs = new HashSet<>();
            boolean oriented = directed;
            require(edges.stream().allMatch(e -> oriented ? arcs.add(List.of(e.from(), e.to()))
                    : pairs.add(new HashSet<>(List.of(e.from(), e.to())))), "Une arête est donnée deux fois.");
        }
    }

    record Scheduling(List<Task> processes, int quantum) implements VisualConfig {

        record Task(String name, int arrival, int duration) {
        }

        public Scheduling {
            processes = bounded(processes, 1, 10, "processus");
            names(processes.stream().map(p -> p == null ? null : p.name()).toList(), 1, 10, MAX_NAME, "un processus");
            processes = processes.stream().map(p -> new Task(p.name().strip(), p.arrival(), p.duration())).toList();
            require(processes.stream().allMatch(p -> p.arrival() >= 0 && p.arrival() <= 100 && p.duration() >= 1 && p.duration() <= 50),
                    "Une arrivée va de 0 à 100, une durée de 1 à 50.");
            require(quantum >= 1 && quantum <= 50, "Le quantum va de 1 à 50.");
        }
    }

    record Paging(List<Integer> references, int frames) implements VisualConfig {

        public Paging {
            references = bounded(references, 1, 40, "pages demandées");
            require(references.stream().allMatch(page -> page != null && page >= 0 && page <= 999), "Un numéro de page va de 0 à 999.");
            require(frames >= 1 && frames <= 8, "Le nombre de cadres va de 1 à 8.");
        }

        /** Vrai si FIFO et LRU ne remplacent pas toujours la même page : sinon, il n'y a rien à comparer. */
        boolean comparesPolicies() {
            // En tête, la prochaine page remplacée.
            List<Integer> fifo = new ArrayList<>();
            List<Integer> lru = new ArrayList<>();
            for (Integer page : references) {
                if (!fifo.contains(page)) {
                    fifo.add(page);
                }
                lru.remove(page);
                lru.add(page);
                if (fifo.size() > frames) {
                    fifo.removeFirst();
                }
                if (lru.size() > frames) {
                    lru.removeFirst();
                }
                if (!Set.copyOf(fifo).equals(Set.copyOf(lru))) {
                    return true;
                }
            }
            return false;
        }
    }

    /** Courbes de fonctions de {@code x}. L'interface lit l'expression avec son propre analyseur, sans l'exécuter. */
    record Function(List<String> expressions, List<Parameter> parameters, double from, double to) implements VisualConfig {

        record Parameter(String name, double min, double max, double value) {
        }

        private static final Pattern EXPRESSION = Pattern.compile("[a-zA-Z0-9_+\\-*/^(). ]{1,120}");
        private static final Set<String> KNOWN = Set.of("x", "e", "pi", "sin", "cos", "tan", "exp", "ln", "log", "sqrt", "abs");

        public Function {
            expressions = bounded(expressions, 1, 3, "fonctions").stream().map(e -> e == null ? "" : e.strip()).toList();
            parameters = bounded(parameters, 0, 4, "paramètres");
            require(parameters.stream().allMatch(p -> p != null && p.name() != null && p.name().matches("[a-zA-Z]") && !KNOWN.contains(p.name())),
                    "Un paramètre porte une seule lettre, autre que x et e.");
            require(parameters.stream().map(Parameter::name).distinct().count() == parameters.size(), "Un paramètre est donné deux fois.");
            require(parameters.stream().allMatch(p -> small(p.min()) && small(p.max()) && p.min() < p.max() && p.value() >= p.min()
                    && p.value() <= p.max()), "Un paramètre va d'un minimum à un maximum plus grand, et sa valeur est entre les deux.");
            require(small(from) && small(to) && from < to, "L'intervalle de x va d'un nombre à un nombre plus grand.");
            Set<String> names = new HashSet<>(KNOWN);
            parameters.forEach(p -> names.add(p.name()));
            require(expressions.stream().allMatch(e -> EXPRESSION.matcher(e).matches() && balanced(e)
                    && Pattern.compile("[a-zA-Z_]+").matcher(e).results().allMatch(word -> names.contains(word.group()))),
                    "Une fonction s'écrit avec x, tes paramètres, + - * / ^ et sin, cos, tan, exp, ln, log, sqrt ou abs.");
        }

        private static boolean small(double value) {
            return Double.isFinite(value) && Math.abs(value) <= 10_000;
        }
    }

    /** Grammaire hors contexte. Une majuscule est une variable, tout autre signe est une lettre du mot. */
    record Grammar(String start, List<Rule> rules) implements VisualConfig {

        /** {@code right} : vide pour ε. */
        record Rule(String left, String right) {
        }

        private static final Pattern VARIABLE = Pattern.compile("[A-Z]");

        public Grammar {
            rules = bounded(rules, 1, 30, "règles").stream().map(r -> new Rule(r == null || r.left() == null ? "" : r.left().strip(),
                    r == null || r.right() == null || r.right().strip().equals("ε") ? "" : r.right().replaceAll("\\s+", ""))).distinct().toList();
            require(rules.stream().allMatch(r -> VARIABLE.matcher(r.left()).matches()), "À gauche d'une règle, écris une seule majuscule.");
            require(rules.stream().allMatch(r -> r.right().length() <= 12), "Le côté droit d'une règle a 12 signes au maximum.");
            Set<String> left = new HashSet<>();
            rules.forEach(r -> left.add(r.left()));
            start = start == null ? "" : start.strip();
            require(left.contains(start), "L'axiome doit avoir au moins une règle.");
            require(rules.stream().flatMap(r -> VARIABLE.matcher(r.right()).results()).allMatch(v -> left.contains(v.group())),
                    "Chaque variable utilisée doit avoir au moins une règle.");
        }
    }

    /** Expression régulière, transformée en automate par l'interface. {@code +} entre deux expressions vaut {@code |}. */
    record Regex(String expression) implements VisualConfig {

        /** Un automate de Glushkov a un état par lettre, plus un. Au-delà, il ne se lit plus. */
        private static final int MAX_LETTERS = 11;
        private static final Pattern SIGNS = Pattern.compile("[\\p{L}\\p{Nd}()|+*?.]{1,60}");

        public Regex {
            expression = expression == null ? "" : expression.replaceAll("\\s+", "");
            require(SIGNS.matcher(expression).matches() && balanced(expression),
                    "Une expression s'écrit avec des lettres, des chiffres, ε, des parenthèses et | + * ?.");
            long letters = expression.codePoints().filter(c -> Character.isLetterOrDigit(c) && c != 'ε').count();
            require(letters <= MAX_LETTERS, "11 lettres au maximum, pour que l'automate reste lisible.");
        }
    }

    /** Table des segments d'un processus. Les adresses à traduire se choisissent à l'écran. */
    record Segmentation(List<Segment> segments) implements VisualConfig {

        record Segment(String name, int base, int limit) {
        }

        private static final int MAX_ADDRESS = 1_000_000;

        public Segmentation {
            segments = bounded(segments, 1, 8, "segments");
            names(segments.stream().map(s -> s == null ? null : s.name()).toList(), 1, 8, MAX_NAME, "un segment");
            segments = segments.stream().map(s -> new Segment(s.name().strip(), s.base(), s.limit())).toList();
            require(segments.stream().allMatch(s -> s.base() >= 0 && s.base() <= MAX_ADDRESS && s.limit() >= 1 && s.limit() <= MAX_ADDRESS),
                    "Une base va de 0 à 1 000 000, une limite de 1 à 1 000 000.");
        }
    }

    /** Figure du plan. L'interface déplace les points et mesure. */
    record Geometry(List<Point> points, List<Figure> figures) implements VisualConfig {

        record Point(String name, double x, double y) {
        }

        /** Cercle : le centre, puis un point du cercle. */
        enum Shape {
            SEGMENT, LINE, VECTOR, CIRCLE, POLYGON
        }

        record Figure(Shape shape, List<String> points) {
        }

        private static final int MAX_COORDINATE = 1000;

        public Geometry {
            points = bounded(points, 1, 12, "points");
            Set<String> known = Set.copyOf(names(points.stream().map(p -> p == null ? null : p.name()).toList(), 1, 12, 6, "un point"));
            points = points.stream().map(p -> new Point(p.name().strip(), p.x(), p.y())).toList();
            require(points.stream().allMatch(p -> Math.abs(p.x()) <= MAX_COORDINATE && Math.abs(p.y()) <= MAX_COORDINATE),
                    "Une coordonnée va de −1000 à 1000.");
            figures = bounded(figures, 0, 12, "figures").stream().map(f -> {
                require(f != null && f.shape() != null, "Choisis segment, droite, vecteur, cercle ou polygone.");
                List<String> used = (f.points() == null ? List.<String>of() : f.points()).stream()
                        .map(name -> member(name, known, "Le point")).toList();
                boolean polygon = f.shape() == Shape.POLYGON;
                require(polygon ? used.size() >= 3 && used.size() <= 8 : used.size() == 2,
                        polygon ? "Un polygone a entre 3 et 8 sommets." : "Une figure relie deux points, sauf un polygone.");
                require(Set.copyOf(used).size() == used.size(), "Une figure utilise deux fois le même point.");
                return new Figure(f.shape(), used);
            }).toList();
        }
    }

    /** Notions reliées, dévoilées une par une dans l'ordre des liens. Convient à toutes les matières. */
    record Diagram(List<String> nodes, List<Link> links) implements VisualConfig {

        record Link(String from, String label, String to) {
        }

        public Diagram {
            nodes = names(nodes, 2, 14, MAX_LABEL, "une notion");
            Set<String> known = Set.copyOf(nodes);
            links = bounded(links, 1, 30, "liens").stream().map(l -> new Link(member(l == null ? null : l.from(), known, "La notion"),
                    l.label() == null ? "" : l.label().strip(), member(l.to(), known, "La notion"))).distinct().toList();
            require(links.stream().allMatch(l -> l.label().length() <= MAX_LABEL), "80 caractères au maximum par lien.");
        }
    }

    /** Lien ajouté par la personne. Un modèle n'en propose jamais : il invente des adresses. */
    record Video(String url) implements VisualConfig {

        public Video {
            url = url == null ? "" : url.strip();
            require(url.length() <= 500 && safe(url), "Colle une adresse complète, qui commence par https://.");
        }

        private static boolean safe(String url) {
            try {
                URI uri = URI.create(url);
                return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null;
            } catch (IllegalArgumentException e) {
                return false;
            }
        }
    }

    private static boolean balanced(String expression) {
        int depth = 0;
        for (char c : expression.toCharArray()) {
            depth += c == '(' ? 1 : c == ')' ? -1 : 0;
            if (depth < 0) {
                return false;
            }
        }
        return depth == 0;
    }

    private static void require(boolean valid, String message) {
        if (!valid) {
            throw new InvalidRequestException(message);
        }
    }

    private static <T> List<T> bounded(List<T> values, int min, int max, String what) {
        List<T> list = values == null ? List.of() : values;
        require(list.size() >= min && list.size() <= max, min == 0 ? "%d %s au maximum.".formatted(max, what)
                : "Entre %d et %d %s.".formatted(min, max, what));
        return list;
    }

    private static List<String> names(List<String> values, int min, int max, int length, String what) {
        List<String> names = bounded(values, min, max, "noms").stream().map(name -> name == null ? "" : name.strip()).toList();
        require(names.stream().allMatch(name -> !name.isEmpty() && name.length() <= length && name.indexOf('\0') < 0),
                "Le nom d'%s a entre 1 et %d caractères.".formatted(what, length));
        require(names.stream().distinct().count() == names.size(), "Deux noms sont identiques.");
        return names;
    }

    private static String member(String name, Set<String> known, String what) {
        String clean = name == null ? "" : name.strip();
        require(known.contains(clean), "%s « %s » n'est pas dans la liste.".formatted(what, clean));
        return clean;
    }

    private static List<String> subset(List<String> names, Set<String> known, String what) {
        return (names == null ? List.<String>of() : names).stream().map(name -> member(name, known, what)).distinct().toList();
    }
}
