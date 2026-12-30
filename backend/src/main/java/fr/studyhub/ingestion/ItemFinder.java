package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.BackgroundJobs;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.StructuredModel;
import fr.studyhub.notification.Notice;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** Fait chercher à un modèle local les passages que leur intitulé n'annonce pas. Il ne fait que des propositions. */
@Component
class ItemFinder {

    private record Key(UUID versionId) {
    }

    record Reply(List<Candidate> elements) {
    }

    record Candidate(String type, String titre, int page, String debut, String fin) {
    }

    private static final int MAX_LENGTH = 6000;

    private static final Map<String, Object> FORMAT = Map.of("type", "object", "required", List.of("elements"),
            "properties", Map.of("elements", Map.of("type", "array", "items", Map.of("type", "object",
                    "required", List.of("type", "titre", "page", "debut", "fin"),
                    "properties", Map.of(
                            "type", Map.of("type", "string", "enum",
                                    Arrays.stream(ItemType.values()).map(Enum::name).toList()),
                            "titre", Map.of("type", "string"), "page", Map.of("type", "integer"),
                            "debut", Map.of("type", "string"), "fin", Map.of("type", "string"))))));

    private final StructuredModel ai;
    private final BackgroundJobs jobs;
    private final AnalysisStore store;
    private final String instructions;

    ItemFinder(StructuredModel ai, BackgroundJobs jobs, AnalysisStore store) throws IOException {
        this.ai = ai;
        this.jobs = jobs;
        this.store = store;
        this.instructions = new ClassPathResource("prompts/reperage-v1.txt").getContentAsString(StandardCharsets.UTF_8);
    }

    /** Dernière recherche depuis le démarrage de l'application, ou nul. */
    BackgroundJobs.State state(UUID versionId) {
        return jobs.state(new Key(versionId));
    }

    void stop(UUID versionId) {
        jobs.stop(new Key(versionId));
    }

    void start(UUID ownerId, UUID courseId, UUID documentId, UUID versionId, LocalModel model) {
        List<PageGroup> groups = PageGroup.split(store.pages(versionId));
        if (groups.isEmpty()) {
            throw new InvalidRequestException("Ce document ne contient aucun texte.");
        }
        jobs.start(new Key(versionId), groups.stream().mapToInt(PageGroup::size).sum(),
                new BackgroundJobs.Announcement(ownerId, Notice.Kind.DOCUMENT, "ITEMS", documentId, courseId,
                        "/documents/" + documentId + "/analyse", state -> "Recherche de passages finie : " + Notice.count(state.found(), "passage trouvé", "passages trouvés"),
                        "La recherche de passages n'a pas abouti"),
                run -> {
            for (PageGroup group : groups) {
                var reply = ai.ask(new AiRequest(ownerId, AiTask.DETECTION, model.name(), model.thinks(false),
                        Set.of(courseId), instructions, List.of(new AiRequest.Message(true, group.prompt())), FORMAT),
                        run.stop(), Reply.class).filter(r -> r.elements() != null);
                if (run.stop().isRequested()) {
                    return;
                }
                run.advance(group.size(), reply.map(r -> keep(ownerId, versionId, group, r)).orElse(0),
                        reply.isEmpty() ? group.size() : 0);
            }
        });
    }

    private int keep(UUID ownerId, UUID versionId, PageGroup group, Reply reply) {
        // Les passages écartés comptent aussi : ils ne doivent pas revenir.
        List<String> known = new ArrayList<>(store.items(versionId).stream().map(i -> simple(i.content())).toList());
        int added = 0;
        for (Candidate candidate : reply.elements()) {
            ItemType type = type(candidate.type());
            if (type == null || candidate.titre() == null || candidate.titre().isBlank()) {
                continue;
            }
            var found = group.find(candidate.page(), candidate.debut(), candidate.fin(), MAX_LENGTH);
            if (found.isEmpty()) {
                continue;
            }
            String content = simple(found.get().content());
            if (known.stream().noneMatch(other -> other.contains(content) || content.contains(other))) {
                known.add(content);
                store.insertItem(ownerId, versionId, new DetectedItem(type, candidate.titre().strip(),
                        found.get().content(), found.get().pageStart(), found.get().pageEnd()), ItemView.Origin.AI);
                added++;
            }
        }
        return added;
    }

    private static String simple(String text) {
        return PassageLocator.simplify(text, null).strip();
    }

    private static ItemType type(String name) {
        try {
            return name == null ? null : ItemType.valueOf(name);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
