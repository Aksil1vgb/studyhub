package fr.studyhub.visual;

import static fr.studyhub.ai.JsonFormat.BOOLEAN;
import static fr.studyhub.ai.JsonFormat.DECIMAL;
import static fr.studyhub.ai.JsonFormat.NUMBER;
import static fr.studyhub.ai.JsonFormat.TEXT;
import static fr.studyhub.ai.JsonFormat.array;
import static fr.studyhub.ai.JsonFormat.object;
import static fr.studyhub.ai.JsonFormat.oneOf;
import static fr.studyhub.ai.ModelText.clean;
import static fr.studyhub.ai.ModelText.harmless;
import static fr.studyhub.ai.ModelText.plain;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.StopSignal;
import fr.studyhub.ai.StructuredModel;
import fr.studyhub.ai.Tally;
import fr.studyhub.ai.Tally.Outcome;
import fr.studyhub.notification.Notice;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Fait choisir à un modèle local ce qui gagne à être vu dans un cours, puis remplir les données du visuel. Il ne calcule
 * et ne dessine rien : une erreur de sa part donne au pire un exemple mal choisi, jamais un déroulement faux.
 */
@Component
class VisualWriter {

    private record Key(UUID courseId) {
    }

    /** Sortes qu'un modèle peut proposer, avec les données à remplir. */
    enum Sorte {
        AUTOMATE(VisualConfig.Automaton.class, object("states", array(TEXT), "initial", array(TEXT), "accepting", array(TEXT),
                "transitions", array(object("from", TEXT, "symbol", TEXT, "to", TEXT)))),
        GRAPHE_PONDERE(VisualConfig.Graph.class, object("nodes", array(TEXT), "directed", BOOLEAN,
                "edges", array(object("from", TEXT, "to", TEXT, "weight", NUMBER)))),
        GRAPHE(VisualConfig.Graph.class, object("nodes", array(TEXT), "directed", BOOLEAN,
                "edges", array(object("from", TEXT, "to", TEXT)))),
        ORDONNANCEMENT(VisualConfig.Scheduling.class, object("processes", array(object("name", TEXT, "arrival", NUMBER,
                "duration", NUMBER)), "quantum", NUMBER)),
        PAGINATION(VisualConfig.Paging.class, object("references", array(NUMBER), "frames", NUMBER)),
        FONCTION(VisualConfig.Function.class, object("parameters", array(object("name", TEXT, "min", DECIMAL, "max", DECIMAL,
                "value", DECIMAL)), "expressions", array(TEXT), "from", DECIMAL, "to", DECIMAL)),
        GRAMMAIRE(VisualConfig.Grammar.class, object("start", TEXT, "rules", array(object("left", TEXT, "right", TEXT)))),
        EXPRESSION_REGULIERE(VisualConfig.Regex.class, object("expression", TEXT)),
        SEGMENTATION(VisualConfig.Segmentation.class, object("segments", array(object("name", TEXT, "base", NUMBER, "limit", NUMBER)))),
        GEOMETRIE(VisualConfig.Geometry.class, object("points", array(object("name", TEXT, "x", DECIMAL, "y", DECIMAL)),
                "figures", array(object("shape", oneOf("SEGMENT", "LINE", "VECTOR", "CIRCLE", "POLYGON"), "points", array(TEXT))))),
        SCHEMA(VisualConfig.Diagram.class, object("nodes", array(TEXT), "links", array(object("from", TEXT, "label", TEXT,
                "to", TEXT))));

        private final Class<? extends VisualConfig> type;
        private final Map<String, Object> format;

        Sorte(Class<? extends VisualConfig> type, Map<String, Object> format) {
            this.type = type;
            this.format = format;
        }
    }

    record Reply(List<Candidate> visuels) {
    }

    record Candidate(Sorte sorte, String titre, String observer, int page, String citation) {
    }

    private static final int MAX_TITLE = 200;
    private static final int MAX_NOTE = 600;
    private static final int MIN_NOTIONS = 3;
    private static final Pattern ABOUT_DETERMINISM = Pattern.compile("non[ -]déterminis|déterminisation|déterminiser|\\bAFN\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Map<String, Object> CHOICE = object("visuels", array(object("page", NUMBER, "citation", TEXT,
            "sorte", oneOf(Arrays.stream(Sorte.values()).map(Sorte::name).toArray(String[]::new)), "titre", TEXT,
            "observer", TEXT)));

    private final StructuredModel ai;
    private final BackgroundJobs jobs;
    private final VisualStore store;
    private final String choiceInstructions;
    private final String dataInstructions;

    VisualWriter(StructuredModel ai, BackgroundJobs jobs, VisualStore store) throws IOException {
        this.ai = ai;
        this.jobs = jobs;
        this.store = store;
        this.choiceInstructions = instructions("visuels-v2");
        this.dataInstructions = instructions("visuel-donnees-v3");
    }

    private static String instructions(String name) throws IOException {
        return new ClassPathResource("prompts/" + name + ".txt").getContentAsString(StandardCharsets.UTF_8);
    }

    BackgroundJobs.State state(UUID courseId) {
        return jobs.state(new Key(courseId));
    }

    void stop(UUID courseId) {
        jobs.stop(new Key(courseId));
    }

    /** Les visuels s'ajoutent au fur et à mesure : un arrêt garde ceux déjà trouvés. */
    void start(UUID ownerId, UUID courseId, CourseMaterial material, LocalModel model) {
        jobs.start(new Key(courseId), material.pageCount(),
                new BackgroundJobs.Announcement(ownerId, Notice.Kind.VISUALS, "VISUALS", courseId, courseId,
                        "/cours/" + courseId + "/visuels", state -> "Visuels prêts : " + Notice.count(state.found(), "nouveau visuel", "nouveaux visuels"),
                        "La préparation des visuels n'a pas abouti"),
                run -> material.read(run,
                reading -> ask(ownerId, courseId, model, choiceInstructions, reading.pages().prompt() + known(ownerId, courseId, reading),
                        CHOICE, run.stop(), Reply.class).filter(reply -> reply.visuels() != null),
                (reading, reply) -> keep(ownerId, courseId, model, reading, reply, run.stop())));
    }

    /** Ce qui existe déjà sur ces pages, même écarté : une seconde demande donnerait les mêmes. */
    private String known(UUID ownerId, UUID courseId, CourseMaterial.Reading reading) {
        List<String> known = store.list(ownerId, courseId).stream()
                .filter(visual -> visual.source() != null && reading.contains(visual.source()))
                .map(visual -> "- " + harmless(visual.title())).toList();
        return known.isEmpty() ? "" : "\nVisuels déjà faits, à ne pas reprendre :\n" + String.join("\n", known) + "\n";
    }

    private int keep(UUID ownerId, UUID courseId, LocalModel model, CourseMaterial.Reading reading, Reply reply, StopSignal stop) {
        Set<String> known = store.list(ownerId, courseId).stream().map(visual -> plain(visual.title())).collect(Collectors.toSet());
        var tally = new Tally();
        int kept = 0;
        for (Candidate candidate : reply.visuels()) {
            String title = clean(candidate.titre());
            String note = clean(candidate.observer());
            if (candidate.sorte() == null || title.isEmpty() || title.length() > MAX_TITLE || note.length() > MAX_NOTE) {
                tally.add(Outcome.MALFORMED);
                continue;
            }
            Optional<Source> source = reading.cited(candidate.page(), candidate.citation());
            if (source.isEmpty()) {
                tally.add(Outcome.UNCITED);
                continue;
            }
            if (!known.add(plain(title))) {
                tally.add(Outcome.KNOWN);
                continue;
            }
            Optional<VisualConfig> config = config(ownerId, courseId, model, candidate.sorte(), title, note, reading, stop);
            if (stop.isRequested()) {
                return kept;
            }
            if (config.isEmpty()) {
                tally.add(Outcome.MALFORMED);
                continue;
            }
            store.insert(ownerId, courseId, Origin.AI, source.get(), title, note, config.get());
            tally.add(Outcome.KEPT);
            kept++;
        }
        tally.log(AiTask.VISUALS);
        return kept;
    }

    private Optional<VisualConfig> config(UUID ownerId, UUID courseId, LocalModel model, Sorte sorte, String title, String note,
            CourseMaterial.Reading reading, StopSignal stop) {
        String prompt = reading.pages().prompt() + "\nSorte : " + sorte + "\nTitre : " + harmless(title) + "\nÀ observer : "
                + harmless(note) + "\n";
        // Une configuration incohérente ne se construit pas : la réponse compte alors comme inutilisable.
        Optional<VisualConfig> config = ask(ownerId, courseId, model, dataInstructions, prompt, sorte.format, stop, sorte.type)
                .map(VisualConfig.class::cast);
        return config.flatMap(c -> c instanceof VisualConfig.Diagram diagram ? grounded(diagram, reading) : Optional.of(c))
                .filter(c -> instructive(c, title + " " + note));
    }

    /** Refuse un exemple qui ne montre pas ce que son titre annonce. */
    private static boolean instructive(VisualConfig config, String announced) {
        return switch (config) {
            case VisualConfig.Automaton automaton -> !ABOUT_DETERMINISM.matcher(announced).find() || !automaton.deterministic();
            case VisualConfig.Paging paging -> paging.comparesPolicies();
            default -> true;
        };
    }

    /** Un schéma affirme quelque chose sur le cours : une notion absente des pages est retirée, avec ses liens. */
    private static Optional<VisualConfig> grounded(VisualConfig.Diagram diagram, CourseMaterial.Reading reading) {
        String pages = " " + plain(reading.pages().prompt()) + " ";
        List<String> nodes = diagram.nodes().stream().filter(node -> !plain(node).isEmpty() && pages.contains(" " + plain(node) + " "))
                .toList();
        List<VisualConfig.Diagram.Link> links = diagram.links().stream()
                .filter(link -> nodes.contains(link.from()) && nodes.contains(link.to())).toList();
        List<String> linked = nodes.stream().filter(node -> links.stream().anyMatch(l -> l.from().equals(node) || l.to().equals(node)))
                .toList();
        return linked.size() < MIN_NOTIONS ? Optional.empty() : Optional.of(new VisualConfig.Diagram(linked, links));
    }

    private <T> Optional<T> ask(UUID ownerId, UUID courseId, LocalModel model, String instructions, String prompt,
            Map<String, Object> format, StopSignal stop, Class<T> type) {
        try {
            return ai.ask(new AiRequest(ownerId, AiTask.VISUALS, model.name(), model.thinks(false), Set.of(courseId), instructions,
                    List.of(new AiRequest.Message(true, prompt)), format), stop, type);
        } catch (InvalidRequestException e) {
            return Optional.empty();
        }
    }
}
