package fr.studyhub.quiz;

import static fr.studyhub.ai.JsonFormat.BOOLEAN;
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
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.StructuredModel;
import fr.studyhub.ai.Tally;
import fr.studyhub.ai.Tally.Outcome;
import fr.studyhub.notification.Notice;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Fait rédiger des questions à un modèle local, en deux temps : il les écrit avec un passage que StudyHub retrouve, puis
 * il y répond sans voir le corrigé. Une question dont les deux réponses diffèrent est fausse ou ambiguë : elle est refusée.
 */
@Component
class QuizWriter {

    private record Key(UUID courseId) {
    }

    enum Niveau {
        CONNAISSANCE(Level.KNOWLEDGE), COMPREHENSION(Level.UNDERSTANDING), APPLICATION(Level.APPLICATION),
        RAISONNEMENT(Level.REASONING);

        private final Level level;

        Niveau(Level level) {
            this.level = level;
        }
    }

    record Reply(List<Candidate> questions) {
    }

    record Candidate(Niveau niveau, String question, String code, List<CandidateChoice> choix, int page, String citation) {
    }

    record CandidateChoice(String texte, boolean juste, String explication) {
    }

    /** Question utilisable, choix mélangés. */
    private record Draft(Level level, String statement, List<Choice> choices, Source source) {

        String letters() {
            return IntStream.range(0, choices.size()).filter(i -> choices.get(i).correct())
                    .mapToObj(QuizWriter::letter).collect(Collectors.joining());
        }
    }

    private static final int MAX_STATEMENT = 600;
    private static final int MAX_CODE = 1500;
    private static final int MAX_CHOICE = 300;
    private static final int MAX_EXPLANATION = 500;

    /** Un choix qui renvoie aux autres n'a plus de sens une fois l'ordre mélangé. */
    private static final Pattern ABOUT_OTHERS = Pattern.compile(
            "^(?:toutes?|tous|aucune?)\\b.*\\b(?:réponses?|choix|propositions?|options?|précédent\\p{L}*|ci-dessus)\\b.*"
                    + "|.*\\b(?:réponses?|choix|options?)\\s+[A-D]\\b.*",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE | Pattern.UNICODE_CHARACTER_CLASS | Pattern.DOTALL);

    private static final Map<String, Object> QUESTIONS = object("questions", array(object(
            "niveau", oneOf("CONNAISSANCE", "COMPREHENSION", "APPLICATION", "RAISONNEMENT"), "question", TEXT, "code", TEXT,
            "choix", array(object("texte", TEXT, "explication", TEXT, "juste", BOOLEAN)), "page", NUMBER, "citation", TEXT)));
    /** Dernière ligne de la vérification. */
    private static final Pattern VERDICT = Pattern.compile("R[ÉE]PONSE\\s*:\\W*(AUCUNE|[A-E](?:\\W+(?:ET\\W+)?[A-E])*)\\W*$",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private final StructuredModel ai;
    private final BackgroundJobs jobs;
    private final QuizStore store;
    private final String instructions;
    private final String checkInstructions;

    QuizWriter(StructuredModel ai, BackgroundJobs jobs, QuizStore store) throws IOException {
        this.ai = ai;
        this.jobs = jobs;
        this.store = store;
        this.instructions = instructions("qcm-v3");
        this.checkInstructions = instructions("qcm-verification-v3");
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

    /** Les questions s'ajoutent au fur et à mesure : un arrêt garde celles déjà vérifiées. */
    void start(UUID ownerId, UUID courseId, CourseMaterial material, LocalModel model) {
        jobs.start(new Key(courseId), material.pageCount(),
                new BackgroundJobs.Announcement(ownerId, Notice.Kind.QUIZ, "QUIZ", courseId, courseId,
                        "/cours/" + courseId + "/qcm", state -> "QCM prêt : " + Notice.count(state.found(), "nouvelle question", "nouvelles questions"),
                        "La préparation du QCM n'a pas abouti"),
                run -> read(ownerId, courseId, material, model, run));
    }

    /** Même rédaction, en attendant la fin. {@code wanted} est relu une fois l'arrêt possible, pour n'en perdre aucun. */
    BackgroundJobs.State write(UUID ownerId, UUID courseId, CourseMaterial material, LocalModel model, BooleanSupplier wanted) {
        return jobs.runNow(new Key(courseId), material.pageCount(), run -> {
            if (wanted.getAsBoolean()) {
                read(ownerId, courseId, material, model, run);
            }
        });
    }

    private void read(UUID ownerId, UUID courseId, CourseMaterial material, LocalModel model, BackgroundJobs.Run run) {
        material.read(run, reading -> verified(ownerId, courseId, reading, model, run), (reading, drafts) -> {
            drafts.forEach(draft -> store.insert(ownerId, courseId, Origin.AI, draft.source(), draft.level(),
                    draft.statement(), draft.choices()));
            return drafts.size();
        });
    }

    /** Vide si une des deux réponses du modèle est inutilisable. */
    private Optional<List<Draft>> verified(UUID ownerId, UUID courseId, CourseMaterial.Reading reading, LocalModel model,
            BackgroundJobs.Run run) {
        String pages = reading.pages().prompt();
        var tally = new Tally();
        return ask(ownerId, courseId, model, instructions, pages + known(ownerId, courseId, reading), QUESTIONS, run, Reply.class)
                .filter(reply -> reply.questions() != null).map(reply -> drafts(ownerId, courseId, reading, reply, tally))
                .flatMap(drafts -> confirmed(ownerId, courseId, pages, drafts, model, run, tally))
                .map(agreed -> {
                    tally.add(Outcome.KEPT, agreed.size());
                    tally.log(AiTask.QUIZ);
                    return agreed;
                });
    }

    /** Questions déjà écrites sur ces pages : sans cette liste, une seconde rédaction donnerait les mêmes. */
    private String known(UUID ownerId, UUID courseId, CourseMaterial.Reading reading) {
        List<String> known = store.list(ownerId, courseId).stream()
                .filter(question -> question.source() != null && reading.contains(question.source()))
                // Sans son code, une ancienne question n'était pas utilisable : elle peut revenir complète.
                .filter(question -> !Statement.incomplete(question.statement()))
                .map(question -> "- " + harmless(Statement.withoutCode(question.statement()))).toList();
        return known.isEmpty() ? "" : "\nQuestions déjà écrites, à ne pas reprendre même autrement :\n" + String.join("\n", known) + "\n";
    }

    private <T> Optional<T> ask(UUID ownerId, UUID courseId, LocalModel model, String instructions, String prompt,
            Map<String, Object> format, BackgroundJobs.Run run, Class<T> type) {
        return ai.ask(new AiRequest(ownerId, AiTask.QUIZ, model.name(), model.thinks(false), Set.of(courseId), instructions,
                List.of(new AiRequest.Message(true, prompt)), format), run.stop(), type);
    }

    private List<Draft> drafts(UUID ownerId, UUID courseId, CourseMaterial.Reading reading, Reply reply, Tally tally) {
        // Les questions écartées comptent aussi : elles ne doivent pas revenir.
        Set<String> known = store.list(ownerId, courseId).stream().map(question -> plain(question.statement()))
                .collect(Collectors.toSet());
        List<Draft> drafts = new ArrayList<>();
        for (Candidate candidate : reply.questions()) {
            String question = clean(candidate.question());
            String code = Statement.unfenced(clean(candidate.code()));
            List<Choice> choices = candidate.choix() == null ? List.of() : new ArrayList<>(candidate.choix().stream()
                    .map(c -> new Choice(clean(c.texte()), c.juste(), clean(c.explication()))).toList());
            if (candidate.niveau() == null || question.isEmpty() || question.length() > MAX_STATEMENT
                    || code.length() > MAX_CODE || !usable(choices)) {
                tally.add(Outcome.MALFORMED);
                continue;
            }
            String statement = Statement.of(question, code);
            if (Statement.incomplete(statement)) {
                tally.add(Outcome.INCOMPLETE);
                continue;
            }
            Optional<Source> source = reading.cited(candidate.page(), candidate.citation());
            if (source.isEmpty()) {
                tally.add(Outcome.UNCITED);
            } else if (!known.add(plain(statement))) {
                tally.add(Outcome.KNOWN);
            } else {
                Collections.shuffle(choices);
                drafts.add(new Draft(candidate.niveau().level, statement, List.copyOf(choices), source.get()));
            }
        }
        return drafts;
    }

    private static boolean usable(List<Choice> choices) {
        Set<String> texts = new HashSet<>();
        long right = choices.stream().filter(Choice::correct).count();
        return choices.size() >= 3 && choices.size() <= 5 && right > 0 && right < choices.size()
                && choices.stream().allMatch(choice -> !choice.text().isEmpty() && choice.text().length() <= MAX_CHOICE
                        && !choice.explanation().isEmpty() && choice.explanation().length() <= MAX_EXPLANATION
                        && !ABOUT_OTHERS.matcher(choice.text()).matches()
                        // Les signes comptent : « a < b » et « a > b » sont deux choix différents.
                        && texts.add(choice.text().toLowerCase().replaceAll("\\s+", " ")));
    }

    /** Questions dont le modèle retrouve les réponses. Vide si aucune vérification n'a abouti. */
    private Optional<List<Draft>> confirmed(UUID ownerId, UUID courseId, String pages, List<Draft> drafts, LocalModel model,
            BackgroundJobs.Run run, Tally tally) {
        List<Draft> confirmed = new ArrayList<>();
        int unusable = 0;
        for (Draft draft : drafts) {
            // Une question à la fois : la réflexion sur quatre questions dépasserait la longueur d'une réponse.
            Optional<String> answer = ai.write(new AiRequest(ownerId, AiTask.QUIZ, model.name(), model.thinks(true), Set.of(courseId),
                    checkInstructions, List.of(new AiRequest.Message(true, pages + quiz(draft)))), run.stop());
            if (run.stop().isRequested()) {
                return Optional.empty();
            }
            Matcher verdict = VERDICT.matcher(answer.orElse(""));
            if (!verdict.find()) {
                unusable++;
                tally.add(Outcome.MALFORMED);
            } else if (letters(verdict.group(1)).equals(draft.letters())) {
                confirmed.add(draft);
            } else {
                tally.add(Outcome.REFUSED);
            }
        }
        return unusable > 0 && unusable == drafts.size() ? Optional.empty() : Optional.of(confirmed);
    }

    private static String letters(String verdict) {
        return verdict.equalsIgnoreCase("AUCUNE") ? "" : verdict.toUpperCase().replaceAll("\\bET\\b|[^A-E]", "").chars().sorted()
                .distinct().mapToObj(Character::toString).collect(Collectors.joining());
    }

    /** La question, sans dire quels choix sont justes. */
    private static String quiz(Draft draft) {
        StringBuilder quiz = new StringBuilder("\nQuestion")
                .append(draft.letters().length() > 1 ? " (plusieurs choix justes) : " : " (un seul choix juste) : ")
                .append(harmless(draft.statement())).append('\n');
        for (int c = 0; c < draft.choices().size(); c++) {
            quiz.append(letter(c)).append(". ").append(harmless(draft.choices().get(c).text())).append('\n');
        }
        return quiz.toString();
    }

    private static String letter(int index) {
        return String.valueOf((char) ('A' + index));
    }
}
