package fr.studyhub.synthesis;

import static fr.studyhub.ai.JsonFormat.NUMBER;
import static fr.studyhub.ai.JsonFormat.TEXT;
import static fr.studyhub.ai.JsonFormat.array;
import static fr.studyhub.ai.JsonFormat.object;
import static fr.studyhub.ai.JsonFormat.oneOf;
import static fr.studyhub.ai.ModelText.clean;
import static fr.studyhub.ai.ModelText.plain;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.StructuredModel;
import fr.studyhub.ingestion.ItemType;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.notification.Notice;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Prépare la synthèse d'un cours. Les définitions, théorèmes, méthodes et exemples validés sont recopiés tels quels. Un
 * modèle local complète, et chacun de ses points doit citer un passage que StudyHub retrouve dans le document.
 */
@Component
class SummaryWriter {

    private record Key(UUID courseId) {
    }

    record Reply(List<Candidate> points) {
    }

    record Candidate(String rubrique, String texte, int page, String citation) {
    }

    record Objectives(List<Objective> objectifs) {
    }

    record Objective(String texte, int point) {
    }

    private static final int MAX_POINT = 1000;
    private static final int MAX_OBJECTIVES = 6;
    private static final int OVERVIEW_LINE = 160;

    /** Les exemples et les objectifs ne se demandent pas ici : les premiers sont recopiés, les seconds viennent à la fin. */
    private static final List<SummarySection> ASKED = List.of(SummarySection.NOTION, SummarySection.DEFINITION,
            SummarySection.PROPERTY, SummarySection.THEOREM, SummarySection.METHOD, SummarySection.PITFALL,
            SummarySection.MEMORIZE);

    private static final Map<String, Object> POINTS = object("points", array(object(
            "rubrique", oneOf(ASKED.stream().map(Enum::name).toArray(String[]::new)), "texte", TEXT, "page", NUMBER,
            "citation", TEXT)));
    private static final Map<String, Object> OBJECTIVES = object("objectifs", array(object("texte", TEXT, "point", NUMBER)));

    private final StructuredModel ai;
    private final BackgroundJobs jobs;
    private final SummaryStore store;
    private final String pointInstructions;
    private final String objectiveInstructions;

    SummaryWriter(StructuredModel ai, BackgroundJobs jobs, SummaryStore store) throws IOException {
        this.ai = ai;
        this.jobs = jobs;
        this.store = store;
        this.pointInstructions = instructions("synthese-v1");
        this.objectiveInstructions = instructions("objectifs-v1");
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

    /**
     * Rien n'est enregistré avant la fin : l'ancienne synthèse reste entière si la rédaction échoue ou s'arrête. Une
     * première synthèse garde ce qui était déjà trouvé.
     */
    void start(UUID ownerId, UUID courseId, CourseMaterial material, LocalModel model) {
        jobs.start(new Key(courseId), material.pageCount(),
                new BackgroundJobs.Announcement(ownerId, Notice.Kind.SUMMARY, "SUMMARY", courseId, courseId,
                        "/cours/" + courseId + "/synthese", state -> "Synthèse prête : " + Notice.count(state.found(), "point", "points"),
                        "La synthèse n'a pas abouti"),
                run -> {
            boolean first = store.list(ownerId, courseId).stream().allMatch(SummaryWriter::byHand);
            List<SummaryPoint> points = new ArrayList<>();
            boolean complete = false;
            try {
                complete = write(ownerId, courseId, material, model, run, points);
            } finally {
                if (complete || first) {
                    // Relus à la fin : un point a pu être écrit ou modifié pendant la rédaction.
                    List<SummaryPoint> kept = kept(ownerId, courseId);
                    store.replaceGenerated(ownerId, courseId, points.stream().filter(point -> isNew(point, kept)).toList());
                }
            }
        });
    }

    /** Faux si l'arrêt a été demandé. */
    private boolean write(UUID ownerId, UUID courseId, CourseMaterial material, LocalModel model, BackgroundJobs.Run run,
            List<SummaryPoint> points) {
        List<SummaryPoint> kept = kept(ownerId, courseId);
        material.documents().forEach(document -> copied(document).stream()
                .filter(point -> isNew(point, kept)).forEach(points::add));
        run.advance(0, points.size(), 0);
        boolean complete = material.read(run,
                reading -> ai.ask(request(ownerId, courseId, model, pointInstructions, reading.pages().prompt(), POINTS),
                        run.stop(), Reply.class).filter(reply -> reply.points() != null),
                (reading, reply) -> {
                    int before = points.size();
                    reply.points().forEach(candidate -> add(candidate, reading, kept, points));
                    return points.size() - before;
                });
        if (complete && !points.isEmpty()) {
            points.addAll(objectives(ownerId, courseId, model, points, run));
        }
        return !run.stop().isRequested();
    }

    private List<SummaryPoint> kept(UUID ownerId, UUID courseId) {
        return store.list(ownerId, courseId).stream().filter(SummaryWriter::byHand).toList();
    }

    private static boolean byHand(SummaryPoint point) {
        return point.origin() == Origin.USER || point.edited();
    }

    private static AiRequest request(UUID ownerId, UUID courseId, LocalModel model, String instructions, String text,
            Map<String, Object> format) {
        return new AiRequest(ownerId, AiTask.SUMMARY, model.name(), model.thinks(false), Set.of(courseId), instructions,
                List.of(new AiRequest.Message(true, text)), format);
    }

    /** Passages validés à la relecture, sans changer un mot. Les exercices ont leur propre place dans l'application. */
    private static List<SummaryPoint> copied(ValidatedText.Content document) {
        return document.items().stream().filter(item -> item.type() != ItemType.EXERCISE)
                .map(item -> new SummaryPoint(null, SummarySection.valueOf(item.type().name()), item.content(),
                        Origin.DOCUMENT, false,
                        CourseMaterial.source(document, item.content(), item.pageStart(), item.pageEnd())))
                .toList();
    }

    private static void add(Candidate candidate, CourseMaterial.Reading reading, List<SummaryPoint> kept,
            List<SummaryPoint> points) {
        SummarySection section = ASKED.stream().filter(s -> s.name().equals(candidate.rubrique())).findFirst().orElse(null);
        String text = clean(candidate.texte());
        if (section == null || text.isEmpty() || text.length() > MAX_POINT) {
            return;
        }
        reading.cited(candidate.page(), candidate.citation())
                .map(source -> new SummaryPoint(null, section, text, Origin.AI, false, source))
                .filter(point -> isNew(point, kept) && isNew(point, points)).ifPresent(points::add);
    }

    /** Faux si un autre point s'appuie déjà sur ce passage dans une rubrique proche, ou dit la même chose. */
    private static boolean isNew(SummaryPoint point, List<SummaryPoint> others) {
        String excerpt = plain(point.source().excerpt());
        return others.stream().noneMatch(other -> plain(other.content()).equals(plain(point.content()))
                || other.source() != null && (other.section() == point.section() || other.origin() == Origin.DOCUMENT)
                && other.section() != SummarySection.EXAMPLE && plain(other.source().excerpt()).contains(excerpt));
    }

    /** Déduits des points déjà vérifiés : chaque objectif reprend la source du point qu'il désigne. */
    private List<SummaryPoint> objectives(UUID ownerId, UUID courseId, LocalModel model, List<SummaryPoint> points,
            BackgroundJobs.Run run) {
        StringBuilder overview = new StringBuilder("<points>\n");
        for (int i = 0; i < points.size() && overview.length() < 12_000; i++) {
            String line = points.get(i).content().replaceAll("\\s+", " ").replace("<", "‹").replace(">", "›");
            overview.append(i + 1).append(". ").append(line, 0, Math.min(line.length(), OVERVIEW_LINE)).append('\n');
        }
        var reply = ai.ask(request(ownerId, courseId, model, objectiveInstructions, overview.append("</points>").toString(),
                OBJECTIVES), run.stop(), Objectives.class);
        List<SummaryPoint> objectives = reply.map(Objectives::objectifs).orElse(List.of()).stream()
                .filter(o -> o.point() >= 1 && o.point() <= points.size() && !clean(o.texte()).isEmpty()
                        && o.texte().length() <= MAX_POINT)
                .limit(MAX_OBJECTIVES)
                .map(o -> new SummaryPoint(null, SummarySection.OBJECTIVE, clean(o.texte()), Origin.AI, false,
                        points.get(o.point() - 1).source()))
                .toList();
        run.advance(0, objectives.size(), 0);
        return objectives;
    }
}
