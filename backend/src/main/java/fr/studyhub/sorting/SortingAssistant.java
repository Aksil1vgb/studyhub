package fr.studyhub.sorting;

import static fr.studyhub.ai.JsonFormat.BOOLEAN;
import static fr.studyhub.ai.JsonFormat.NUMBER;
import static fr.studyhub.ai.JsonFormat.TEXT;
import static fr.studyhub.ai.JsonFormat.object;
import static fr.studyhub.ai.JsonFormat.oneOf;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.ModelText;
import fr.studyhub.ai.StopSignal;
import fr.studyhub.ai.StructuredModel;
import fr.studyhub.document.DocumentRole;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Fait proposer à un modèle local où ranger des fichiers, un par un. Les propositions restent en mémoire. */
@Component
class SortingAssistant {

    private record Key(UUID ownerId) {
    }

    /** {@code matiere} : numéro dans la liste, ou 0 pour en créer une du nom de la discipline. */
    record SubjectReply(String theme, String type, String discipline, int matiere) {
    }

    /** {@code cours} : numéro dans la liste, ou 0 pour un nouveau. */
    record CourseReply(int cours, String titre, String chapitre) {
    }

    record CheckReply(boolean convient) {
    }

    // Le sujet et la discipline d'abord : les dire oblige le modèle à lire avant de choisir.
    private static final Map<String, Object> SUBJECT = object("theme", TEXT, "discipline", TEXT, "matiere", NUMBER, "type",
            oneOf(Arrays.stream(DocumentRole.values()).map(Enum::name).toArray(String[]::new)));
    private static final Map<String, Object> COURSE = object("cours", NUMBER, "titre", TEXT, "chapitre", TEXT);

    private static final Map<String, Object> CHECK = object("convient", BOOLEAN);

    private final StructuredModel ai;
    private final BackgroundJobs jobs;
    private final String subjectInstructions;
    private final String courseInstructions;
    private final String checkInstructions;
    private final Map<UUID, List<SortingController.Proposal>> proposals = new ConcurrentHashMap<>();

    SortingAssistant(StructuredModel ai, BackgroundJobs jobs) throws IOException {
        this.ai = ai;
        this.jobs = jobs;
        this.subjectInstructions = new ClassPathResource("prompts/rangement-matiere-v3.txt").getContentAsString(StandardCharsets.UTF_8);
        this.courseInstructions = new ClassPathResource("prompts/rangement-cours-v3.txt").getContentAsString(StandardCharsets.UTF_8);
        this.checkInstructions = new ClassPathResource("prompts/rangement-verification-v1.txt").getContentAsString(StandardCharsets.UTF_8);
    }

    SortingController.Sorting state(UUID ownerId) {
        // Lu avant les propositions : à la fin du travail, la liste est complète.
        var job = jobs.state(new Key(ownerId));
        List<SortingController.Proposal> list = proposals.getOrDefault(ownerId, List.of());
        synchronized (list) {
            return new SortingController.Sorting(job, new ArrayList<>(list));
        }
    }

    void stop(UUID ownerId) {
        jobs.stop(new Key(ownerId));
    }

    /** {@code subject} : matière choisie par la personne, ou vide. */
    synchronized void start(UUID ownerId, String subject, List<SortingController.NamedText> files, Places places, LocalModel model) {
        Key key = new Key(ownerId);
        var last = jobs.state(key);
        if (last != null && last.running()) {
            throw new InvalidRequestException("Un rangement est déjà en cours. Attends quelques secondes, puis réessaie.");
        }
        List<SortingController.Proposal> results = Collections.synchronizedList(new ArrayList<>());
        proposals.put(ownerId, results);
        // Quitter la page arrête ce travail : il n'y a personne à prévenir.
        jobs.start(key, files.size(), null, run -> {
            for (var file : files) {
                Optional<SortingController.Proposal> found = ask(ownerId, subject, file, places, model, run.stop());
                if (run.stop().isRequested()) {
                    return;
                }
                // Deux fichiers du même nouveau cours doivent se retrouver ensemble.
                found.ifPresent(p -> places.add(p.subject(), p.chapter(), p.course()));
                results.add(found.orElse(null));
                run.advance(1, found.isPresent() ? 1 : 0, found.isPresent() ? 0 : 1);
            }
        });
    }

    /** La matière, puis le cours parmi ceux de cette matière : le modèle choisit mieux dans une liste courte et numérotée. */
    private Optional<SortingController.Proposal> ask(UUID ownerId, String chosen, SortingController.NamedText file, Places places,
            LocalModel model, StopSignal stop) {
        String text = "<fichier>\nNom : %s\n\n%s\n</fichier>".formatted(ModelText.harmless(line(file.name(), 255)),
                ModelText.harmless(file.text()));
        SubjectReply reply = ai.ask(request(ownerId, model, subjectInstructions,
                "<matieres>\n%s\n0. Aucune de ces matières\n</matieres>\n\n%s".formatted(places.prompt(), text), SUBJECT), stop,
                SubjectReply.class).orElse(null);
        if (reply == null) {
            return Optional.empty();
        }
        // Mêmes longueurs que dans la base.
        String discipline = line(reply.discipline(), 120);
        String theme = ModelText.harmless(line(reply.theme(), 300));
        Places.Subject subject = !chosen.isEmpty() ? places.named(chosen)
                : Places.key(discipline).isEmpty() ? places.subject(reply.matiere(), "") : places.subject(0, discipline);
        if (chosen.isEmpty() && !places.has(subject)) {
            // Le modèle préfère à tort une matière connue mais voisine : il doit confirmer, devant les cours de celle-ci, sauf si les noms se ressemblent.
            Places.Subject known = places.subject(reply.matiere(), discipline);
            if (places.has(known) && (Places.alike(known, discipline) || ai.ask(request(ownerId, model, checkInstructions,
                    "Matière : %s\n\n<cours>\n%s\n</cours>\n\nSujet du fichier : %s\nDiscipline du fichier : %s".formatted(
                            ModelText.harmless(known.name()), known.prompt(), theme, ModelText.harmless(discipline)), CHECK),
                    stop, CheckReply.class).map(CheckReply::convient).orElse(true))) {
                subject = known;
            }
        }
        if (Places.key(subject.name()).isEmpty()) {
            return Optional.empty();
        }
        Places.Subject found = subject;
        DocumentRole role = Arrays.stream(DocumentRole.values()).filter(r -> r.name().equals(reply.type())).findFirst()
                .orElse(DocumentRole.COURS);
        return ai.ask(request(ownerId, model, courseInstructions, "Matière : %s\n\n<cours>\n%s\n</cours>\n\nSujet du fichier : %s\n\n%s".formatted(
                ModelText.harmless(found.name()), found.prompt(), theme, text), COURSE), stop, CourseReply.class)
                .map(c -> Places.course(found, c.cours(), line(c.titre(), 200), line(c.chapitre(), 200)))
                .map(course -> new SortingController.Proposal(found.name(), course.chapter(), course.title(), role));
    }

    private static AiRequest request(UUID ownerId, LocalModel model, String instructions, String prompt, Map<String, Object> format) {
        return new AiRequest(ownerId, AiTask.SORTING, model.name(), model.thinks(false), Set.of(), instructions,
                List.of(new AiRequest.Message(true, prompt)), format);
    }

    private static String line(String text, int max) {
        String clean = ModelText.clean(text).replaceAll("[\\s\\p{Cntrl}]+", " ").strip();
        return clean.length() <= max ? clean : clean.substring(0, max).strip();
    }
}
