package fr.studyhub.exercise;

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
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.ModelGateway;
import fr.studyhub.ai.StopSignal;
import fr.studyhub.ai.StructuredModel;
import fr.studyhub.ai.Tally;
import fr.studyhub.ai.Tally.Outcome;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.notification.Notice;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.AiException;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Fait rédiger par un modèle local de nouveaux exercices, les aides d'un exercice et un avis sur une réponse. */
@Component
class ExerciseWriter {

    private record NewKey(UUID courseId) {
    }

    private record GuideKey(UUID exerciseId) {
    }

    private record ReviewKey(UUID exerciseId) {
    }

    enum Difficulte {
        FACILE(Difficulty.EASY), MOYEN(Difficulty.MEDIUM), DIFFICILE(Difficulty.HARD);

        private final Difficulty difficulty;

        Difficulte(Difficulty difficulty) {
            this.difficulty = difficulty;
        }
    }

    record NewReply(List<Candidate> exercices) {
    }

    record Candidate(String titre, String enonce, int page, String citation) {
    }

    /** {@code solution} : nulle quand la correction est déjà complète. */
    record GuideReply(Difficulte difficulte, List<String> notions, String indice, String methode, String solution,
            String erreurs) {
    }

    record ReviewReply(List<String> juste, List<String> faux, String conseil) {
    }

    private static final int MAX_TITLE = 200;
    private static final int MAX_NOTIONS = 5;
    private static final int MAX_NOTION = 80;
    private static final int MAX_REMARKS = 5;
    /** Place gardée pour la comparaison dans la demande d'avis. */
    private static final int MAX_COMPARISON = 4000;

    private static final Map<String, Object> DIFFICULTY = oneOf("FACILE", "MOYEN", "DIFFICILE");
    private static final Map<String, Object> NEW = object("exercices", array(object("titre", TEXT, "enonce", TEXT,
            "page", NUMBER, "citation", TEXT)));
    private static final Map<String, Object> GUIDE = object("notions", array(TEXT), "methode", TEXT, "erreurs", TEXT,
            "indice", TEXT, "difficulte", DIFFICULTY);
    private static final Map<String, Object> GUIDE_WITH_SOLUTION = object("notions", array(TEXT), "methode", TEXT,
            "solution", TEXT, "erreurs", TEXT, "indice", TEXT, "difficulte", DIFFICULTY);
    private static final Map<String, Object> REVIEW = object("juste", array(TEXT), "faux", array(TEXT), "conseil", TEXT);

    /** À la place d'une remarque qui dévoilait un résultat. */
    static final String HIDDEN_REMARK = "Un de tes résultats est faux ou manquant. Refais chaque étape en écrivant ce qu'elle utilise.";

    private final StructuredModel ai;
    private final ModelGateway gateway;
    private final BackgroundJobs jobs;
    private final ExerciseStore store;
    private final ExerciseSolver solver;
    private final String newInstructions;
    private final String guideInstructions;
    private final String compareInstructions;
    private final String reviewInstructions;

    ExerciseWriter(StructuredModel ai, ModelGateway gateway, BackgroundJobs jobs, ExerciseStore store,
            ExerciseSolver solver) throws IOException {
        this.ai = ai;
        this.gateway = gateway;
        this.jobs = jobs;
        this.store = store;
        this.solver = solver;
        this.newInstructions = instructions("exercices-v3");
        this.guideInstructions = instructions("exercice-aides-v1");
        this.compareInstructions = instructions("exercice-comparaison-v1");
        this.reviewInstructions = instructions("exercice-avis-v2");
    }

    private static String instructions(String name) throws IOException {
        return new ClassPathResource("prompts/" + name + ".txt").getContentAsString(StandardCharsets.UTF_8);
    }

    // --- Nouveaux exercices

    BackgroundJobs.State newState(UUID courseId) {
        return jobs.state(new NewKey(courseId));
    }

    void stopNew(UUID courseId) {
        jobs.stop(new NewKey(courseId));
    }

    void startNew(UUID ownerId, UUID courseId, CourseMaterial material, LocalModel model) {
        Set<UUID> lessons = material.documents().stream().map(ValidatedText.Content::documentId).collect(Collectors.toSet());
        jobs.start(new NewKey(courseId), material.pageCount(),
                new BackgroundJobs.Announcement(ownerId, Notice.Kind.EXERCISES, "EXERCISES", courseId, courseId,
                        "/cours/" + courseId + "/exercices", state -> "Exercices prêts : " + Notice.count(state.found(), "nouvel exercice", "nouveaux exercices"),
                        "La préparation des exercices n'a pas abouti"),
                run -> material.read(run,
                reading -> ask(ownerId, courseId, model, newInstructions,
                        reading.pages().prompt() + known(ownerId, courseId, reading), NEW, run.stop(), NewReply.class)
                        .filter(reply -> reply.exercices() != null),
                (reading, reply) -> keep(ownerId, courseId, model, reading, reply, lessons, run.stop())));
    }

    /** Exercices déjà écrits sur ces pages : sans cette liste, une seconde demande donnerait les mêmes. */
    private String known(UUID ownerId, UUID courseId, CourseMaterial.Reading reading) {
        List<String> known = store.list(ownerId, courseId).stream()
                .filter(exercise -> exercise.origin() == Origin.AI && exercise.source() != null
                        && reading.contains(exercise.source()))
                .map(exercise -> "- " + harmless(exercise.title())).toList();
        return known.isEmpty() ? "" : "\nExercices déjà écrits, à ne pas reprendre :\n" + String.join("\n", known) + "\n";
    }

    private int keep(UUID ownerId, UUID courseId, LocalModel model, CourseMaterial.Reading reading, NewReply reply,
            Set<UUID> lessons, StopSignal stop) {
        Set<String> known = store.list(ownerId, courseId).stream().map(exercise -> plain(exercise.statement()))
                .collect(Collectors.toSet());
        var tally = new Tally();
        int kept = 0;
        for (Candidate candidate : reply.exercices()) {
            String statement = clean(candidate.enonce());
            Optional<Source> source = reading.cited(candidate.page(), candidate.citation());
            if (clean(candidate.titre()).isEmpty() || statement.isEmpty()) {
                tally.add(Outcome.MALFORMED);
                continue;
            }
            if (source.isEmpty()) {
                tally.add(Outcome.UNCITED);
                continue;
            }
            if (!known.add(plain(statement))) {
                tally.add(Outcome.KNOWN);
                continue;
            }
            String title = title(candidate.titre());
            var solved = solver.solve(ownerId, courseId, statement, lessons, model, stop);
            boolean sure = !solved.solution().isEmpty()
                    && solver.flawless(ownerId, courseId, statement, solved.solution(), model, stop);
            Optional<GuideReply> guide = !sure ? Optional.empty()
                    : guide(ownerId, courseId, model, title + "\n" + statement, solved.solution(), GUIDE, stop);
            if (stop.isRequested()) {
                return kept;
            }
            if (!sure) {
                tally.add(switch (solved.outcome()) {
                    case INCOMPLETE -> Outcome.INCOMPLETE;
                    case UNUSABLE -> Outcome.MALFORMED;
                    default -> Outcome.REFUSED;
                });
                continue;
            }
            UUID id = store.insert(ownerId, courseId, Origin.AI, source.get(), title, statement);
            store.guide(ownerId, id, guide.map(g -> difficulty(g.difficulte())).orElse(null),
                    guide.map(g -> notions(g.notions())).orElse(List.of()), guide(guide, solved.solution(), statement), Origin.AI);
            kept++;
            tally.add(Outcome.KEPT);
        }
        tally.log(AiTask.EXERCISES);
        return kept;
    }

    // --- Aides d'un exercice

    BackgroundJobs.State guideState(UUID exerciseId) {
        return jobs.state(new GuideKey(exerciseId));
    }

    void stopGuide(UUID exerciseId) {
        jobs.stop(new GuideKey(exerciseId));
    }

    /**
     * Une correction de l'enseignant suffit. Sinon l'exercice est d'abord résolu, et rien n'est gardé si le modèle n'est
     * pas sûr de sa solution.
     *
     * @param lessons documents de cours où chercher des passages utiles
     */
    void startGuide(UUID ownerId, Exercise exercise, Set<UUID> lessons, LocalModel model) {
        String statement = exercise.title() + "\n" + exercise.statement();
        boolean corrected = exercise.corrected();
        if (corrected) {
            requireRoom(statement.length() + reference(exercise).length() + guideInstructions.length());
        } else {
            solver.requireRoom(statement, model);
        }
        jobs.start(new GuideKey(exercise.id()), 1,
                new BackgroundJobs.Announcement(ownerId, Notice.Kind.EXERCISES, "GUIDE", exercise.id(), exercise.courseId(),
                        "/exercices/" + exercise.id(), state -> "Aides prêtes pour un exercice",
                        "Les aides d'un exercice n'ont pas abouti"),
                run -> {
            String reference = corrected ? reference(exercise) : solution(ownerId, exercise, lessons, model, run.stop());
            Optional<GuideReply> reply = run.stop().isRequested() ? Optional.empty() : guide(ownerId, exercise.courseId(),
                    model, statement, reference, corrected ? GUIDE_WITH_SOLUTION : GUIDE, run.stop());
            if (run.stop().isRequested()) {
                return;
            }
            // Sans les autres aides, une solution sûre sert déjà.
            if (reply.isPresent() || !corrected) {
                var guide = guide(reply, corrected ? reply.map(r -> clean(r.solution())).orElse("") : reference, statement);
                // Ce que la personne a écrit, même pendant ce travail, reste.
                Exercise now = store.get(ownerId, exercise.id());
                store.guide(ownerId, exercise.id(), now.difficulty() == null ? reply.map(r -> difficulty(r.difficulte())).orElse(null)
                                : now.difficulty(), now.notions().isEmpty() ? reply.map(r -> notions(r.notions())).orElse(List.of())
                                : now.notions(), now.guideOrigin() == Origin.USER ? now.guide().completedBy(guide) : guide, Origin.AI);
                run.advance(1, 1, 0);
            } else {
                run.advance(1, 0, 1);
            }
        });
    }

    /** Solution sûre, ou vide si l'arrêt est demandé. */
    private String solution(UUID ownerId, Exercise exercise, Set<UUID> lessons, LocalModel model, StopSignal stop) {
        var solved = solver.solve(ownerId, exercise.courseId(), exercise.title() + "\n" + exercise.statement(), lessons, model, stop);
        if (solved.solution().isEmpty() && !stop.isRequested()) {
            throw AiException.unsure(switch (solved.outcome()) {
                case INCOMPLETE -> "Le modèle ne peut pas résoudre cet exercice : il manque une donnée ou une figure dans l'énoncé, "
                        + "ou il a plusieurs lectures possibles. Complète l'énoncé, ou écris toi-même la correction.";
                case UNUSABLE -> "Le modèle n'a pas pu finir sa résolution. Tu peux réessayer, ou couper l'exercice en plusieurs.";
                default -> "Le modèle a résolu l'exercice deux fois et n'a pas trouvé la même réponse. Aucune correction n'est "
                        + "enregistrée, car elle pourrait être fausse.";
            });
        }
        return solved.solution();
    }

    private Optional<GuideReply> guide(UUID ownerId, UUID courseId, LocalModel model, String statement, String reference,
            Map<String, Object> format, StopSignal stop) {
        return ask(ownerId, courseId, model, guideInstructions, subject(statement, reference), format, stop, GuideReply.class);
    }

    /** Un indice qui donne un résultat n'en est plus un : il est retiré. */
    private static Exercise.Guide guide(Optional<GuideReply> reply, String solution, String statement) {
        String hint = reply.map(r -> clean(r.indice())).orElse("");
        return new Exercise.Guide(Spoiler.in(hint, solution, statement) ? "" : hint, reply.map(r -> clean(r.methode())).orElse(""),
                solution, reply.map(r -> clean(r.erreurs())).orElse(""));
    }

    // --- Avis sur une réponse

    BackgroundJobs.State reviewState(UUID exerciseId) {
        return jobs.state(new ReviewKey(exerciseId));
    }

    void stopReview(UUID exerciseId) {
        jobs.stop(new ReviewKey(exerciseId));
    }

    /** @param lessons documents de cours où chercher des passages utiles, si l'exercice est à résoudre d'abord */
    void startReview(UUID ownerId, Exercise exercise, ExerciseAttempt attempt, Set<UUID> lessons, LocalModel model) {
        String statement = exercise.title() + "\n" + exercise.statement();
        String answer = "<reponse>\n" + harmless(attempt.answer()) + "\n</reponse>\n";
        boolean corrected = exercise.corrected();
        int length = statement.length() + answer.length() + (corrected ? reference(exercise).length() : 0);
        requireRoom(length + MAX_COMPARISON + reviewInstructions.length());
        if (length + compareInstructions.length() > gateway.maxPromptCharacters(model.thinks(true))) {
            throw tooLong();
        }
        if (!corrected) {
            solver.requireRoom(statement, model);
        }
        jobs.start(new ReviewKey(exercise.id()), 1,
                new BackgroundJobs.Announcement(ownerId, Notice.Kind.EXERCISES, "REVIEW", exercise.id(), exercise.courseId(),
                        "/exercices/" + exercise.id(), state -> "Avis prêt sur ta réponse",
                        "L'avis sur ta réponse n'a pas abouti"),
                run -> {
            String reference = corrected ? reference(exercise) : solution(ownerId, exercise, lessons, model, run.stop());
            Optional<ReviewReply> reply = run.stop().isRequested() ? Optional.empty()
                    : review(ownerId, exercise.courseId(), model, subject(statement, reference) + answer, run.stop());
            if (run.stop().isRequested()) {
                return;
            }
            String visible = statement + "\n" + attempt.answer();
            boolean kept = reply.map(r -> store.review(ownerId, attempt.id(), attempt.answer(), new ExerciseAttempt.Review(
                    right(r.juste(), visible), wrong(r.faux(), visible),
                    Spoiler.unseen(clean(r.conseil()), visible) ? "" : clean(r.conseil())))).orElse(false);
            run.advance(1, kept ? 1 : 0, reply.isPresent() ? 0 : 1);
        });
    }

    /** Compare en réfléchissant, puis écrit l'avis : en une seule fois, un petit modèle approuve des résultats faux. */
    private Optional<ReviewReply> review(UUID ownerId, UUID courseId, LocalModel model, String subject, StopSignal stop) {
        return ai.write(new AiRequest(ownerId, AiTask.EXERCISES, model.name(), model.thinks(true), Set.of(courseId),
                        compareInstructions, List.of(new AiRequest.Message(true, subject))), stop)
                .map(comparison -> comparison.substring(0, Math.min(comparison.length(), MAX_COMPARISON)))
                .flatMap(comparison -> ask(ownerId, courseId, model, reviewInstructions,
                        subject + "<analyse>\n" + harmless(comparison) + "\n</analyse>\n", REVIEW, stop, ReviewReply.class));
    }

    // --- Commun

    private <T> Optional<T> ask(UUID ownerId, UUID courseId, LocalModel model, String instructions,
            String prompt, Map<String, Object> format, StopSignal stop, Class<T> type) {
        return ai.ask(new AiRequest(ownerId, AiTask.EXERCISES, model.name(), model.thinks(false), Set.of(courseId),
                instructions, List.of(new AiRequest.Message(true, prompt)), format), stop, type);
    }

    private void requireRoom(int length) {
        if (length > gateway.maxPromptCharacters(false, true)) {
            throw tooLong();
        }
    }

    private static InvalidRequestException tooLong() {
        return new InvalidRequestException("Cet exercice est trop long pour le modèle local. Coupe-le en plusieurs exercices.");
    }

    /** Celle de l'enseignant d'abord : elle fait foi. */
    private static String reference(Exercise exercise) {
        return exercise.correction() != null ? exercise.correction().excerpt() : exercise.guide().solution();
    }

    private static String subject(String statement, String reference) {
        return "<enonce>\n" + harmless(statement) + "\n</enonce>\n<correction>\n" + harmless(reference) + "\n</correction>\n";
    }

    private static Difficulty difficulty(Difficulte value) {
        return value == null ? null : value.difficulty;
    }

    private static String title(String text) {
        String title = clean(text).replaceAll("\\s+", " ");
        return title.length() <= MAX_TITLE ? title : title.substring(0, MAX_TITLE - 1).strip() + "…";
    }

    private static List<String> notions(List<String> notions) {
        return texts(notions).stream().filter(notion -> notion.length() <= MAX_NOTION).distinct().limit(MAX_NOTIONS).toList();
    }

    /** Un point juste ne parle que de ce que la personne a écrit : sinon, il est retiré. */
    private static List<String> right(List<String> remarks, String visible) {
        return texts(remarks).stream().filter(remark -> !Spoiler.unseen(remark, visible)).distinct().limit(MAX_REMARKS).toList();
    }

    private static List<String> wrong(List<String> remarks, String visible) {
        return texts(remarks).stream().map(remark -> Spoiler.masked(remark, visible))
                .map(remark -> Spoiler.unseen(remark, visible) ? HIDDEN_REMARK : remark).distinct().limit(MAX_REMARKS).toList();
    }

    private static List<String> texts(List<String> texts) {
        List<String> clean = new ArrayList<>();
        for (String text : texts == null ? List.<String>of() : texts) {
            if (!clean(text).isEmpty()) {
                clean.add(clean(text));
            }
        }
        return clean;
    }
}
