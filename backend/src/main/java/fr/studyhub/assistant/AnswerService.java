package fr.studyhub.assistant;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import fr.studyhub.ai.AiListener;
import fr.studyhub.ai.AiMode;
import fr.studyhub.ai.AiRequest;
import fr.studyhub.ai.AiResult;
import fr.studyhub.ai.AiRouter;
import fr.studyhub.ai.AiTask;
import fr.studyhub.ai.Benchmark;
import fr.studyhub.ai.CloudModel;
import fr.studyhub.ai.CloudNotAllowedException;
import fr.studyhub.ai.LocalModel;
import fr.studyhub.ai.ModelCatalog;
import fr.studyhub.ai.ModelGateway;
import fr.studyhub.ai.StopSignal;
import fr.studyhub.auth.CurrentUser;
import fr.studyhub.notification.Notice;
import fr.studyhub.notification.Notifications;
import fr.studyhub.search.DocumentSearch;
import fr.studyhub.search.Passage;
import fr.studyhub.shared.AiException;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Rédige une réponse, l'envoie au fil de l'eau et l'enregistre, même incomplète. La rédaction ne dépend pas de la page
 * qui l'a demandée : elle continue si cette page se ferme, et une autre peut la suivre.
 */
@Service
class AnswerService {

    private static final Logger log = LoggerFactory.getLogger(AnswerService.class);

    /** Phrase demandée au modèle dans prompts/sources-v1.txt, reconnue dans sa réponse. */
    private static final String NOT_FOUND = "Je ne trouve pas la réponse dans tes documents.";
    private static final int MAX_PASSAGES = 6;
    private static final int SHORT_QUESTION = 60;

    private final ConversationStore store;
    private final PromptBuilder prompts;
    private final ModelGateway gateway;
    private final ModelCatalog catalog;
    private final Benchmark benchmark;
    private final AiRouter router;
    private final DocumentSearch search;
    private final CurrentUser currentUser;
    private final Notifications notifications;

    /** Réponses en cours, par conversation. */
    private final Map<UUID, Output> running = new ConcurrentHashMap<>();

    AnswerService(ConversationStore store, PromptBuilder prompts, ModelGateway gateway, ModelCatalog catalog,
            Benchmark benchmark, AiRouter router, DocumentSearch search, CurrentUser currentUser, Notifications notifications) {
        this.store = store;
        this.prompts = prompts;
        this.gateway = gateway;
        this.catalog = catalog;
        this.benchmark = benchmark;
        this.router = router;
        this.search = search;
        this.currentUser = currentUser;
        this.notifications = notifications;
    }

    boolean isAnswering(UUID conversationId) {
        return running.containsKey(conversationId);
    }

    void requireIdle(UUID conversationId) {
        if (isAnswering(conversationId)) {
            throw alreadyAnswering();
        }
    }

    void stop(UUID conversationId) {
        Output output = running.get(conversationId);
        if (output != null) {
            output.stop.request();
        }
    }

    /** Suit la réponse en cours, en commençant par ce qui est déjà écrit. Vide s'il n'y en a pas. */
    Optional<SseEmitter> follow(UUID conversationId) {
        store.get(currentUser.id(), conversationId);
        return Optional.ofNullable(running.get(conversationId)).map(Output::follow);
    }

    /**
     * Répond à la dernière question, ou recommence la réponse. Tout ce qui peut échouer simplement est vérifié
     * avant d'ouvrir le flux, pour renvoyer une erreur ordinaire.
     */
    SseEmitter answer(UUID conversationId, ConversationController.AnswerRequest request) {
        UUID ownerId = currentUser.id();
        ConversationView conversation = store.get(ownerId, conversationId);
        List<ConversationStore.StoredMessage> messages = store.messages(ownerId, conversationId);
        while (!messages.isEmpty() && messages.getLast().view().role() != MessageView.Role.USER) {
            messages = messages.subList(0, messages.size() - 1);
        }
        if (messages.isEmpty()) {
            throw new InvalidRequestException("Pose d'abord une question.");
        }
        if (request.mode() == AiMode.CLOUD) {
            if (request.cloudModelId() == null) {
                throw new InvalidRequestException("Choisis un modèle en ligne.");
            }
        } else {
            benchmark.requireIdle();
            if (request.mode() == AiMode.LOCAL) {
                catalog.require(request.model());
            }
        }
        if (request.documents() && !search.isReady(ownerId)) {
            throw new InvalidRequestException("Aucun document n'est prêt. Valide d'abord l'analyse d'un document.");
        }
        Demand demand = new Demand(ownerId, conversation, messages, prompts.context(conversation), request);

        Output output = new Output();
        SseEmitter emitter = output.follow();
        if (running.putIfAbsent(conversationId, output) != null) {
            throw alreadyAnswering();
        }
        Thread.ofVirtual().name("reponse-" + conversationId).start(() -> write(demand, output));
        return emitter;
    }

    /** Tout ce qui dépend du compte connecté, lu pendant la requête. */
    private record Demand(UUID ownerId, ConversationView conversation, List<ConversationStore.StoredMessage> messages,
            PromptBuilder.Context context, ConversationController.AnswerRequest request) {

        String question() {
            return messages.getLast().view().content();
        }
    }

    /** Demande prête à partir. {@code reason} est nulle si la personne a choisi elle-même le modèle. */
    private record Attempt(AiRequest request, List<Passage> passages, AiRouter.Reason reason) {
    }

    private void write(Demand demand, Output output) {
        StopSignal stop = output.stop;
        long start = System.nanoTime();
        Map<String, Object> error = null;
        MessageView.Status status = MessageView.Status.INTERRUPTED;
        Attempt attempt = null;
        try {
            List<Passage> found = List.of();
            if (demand.request().documents()) {
                output.step("searching");
                found = find(demand);
                output.step("preparing");
            }
            if (demand.request().documents() && found.isEmpty()) {
                // Sans passage, le modèle ne pourrait que répondre de lui-même.
                if (!stop.isRequested()) {
                    output.text(NOT_FOUND);
                    status = MessageView.Status.COMPLETE;
                }
            } else {
                attempt = choose(demand, found);
                output.route(attempt);
                AiResult result;
                try {
                    result = gateway.generate(attempt.request(), stop, output);
                } catch (AiException e) {
                    if (demand.request().mode() != AiMode.AUTOMATIC || attempt.request().cloud() == null
                            || !output.text.isEmpty() || stop.isRequested()) {
                        throw e;
                    }
                    log.warn("Pas de réponse en ligne, reprise sur l'ordinateur", e);
                    attempt = local(demand, found, AiRouter.Reason.CLOUD_FAILED);
                    output.route(attempt);
                    result = gateway.generate(attempt.request(), stop, output);
                }
                if (!result.stopped()) {
                    status = result.truncated() ? MessageView.Status.TRUNCATED : MessageView.Status.COMPLETE;
                }
                if (!result.stopped() && output.text.toString().isBlank()) {
                    error = error(AiException.Code.AI_FAILED.name(), result.truncated()
                            ? "Le modèle a utilisé toute la place disponible pour réfléchir. Réessaie sans la réflexion, ou avec un autre modèle."
                            : "Le modèle a renvoyé une réponse vide. Réessaie.");
                }
            }
        } catch (CloudNotAllowedException e) {
            error = Map.of("code", "CLOUD_NOT_ALLOWED", "message", notAllowed(e), "providerId", e.model().providerId(),
                    "provider", e.model().provider(),
                    "courses", e.courses().stream().filter(course -> course.title() != null).toList());
        } catch (AiException e) {
            log.warn("Réponse impossible", e);
            error = error(e.code().name(), e.getMessage());
        } catch (RuntimeException e) {
            log.error("Réponse interrompue", e);
            error = error("INTERNAL_ERROR", "Une erreur interne a interrompu la réponse.");
        }
        boolean deleted = false;
        try {
            String text = output.text.toString().strip();
            if (!text.isEmpty()) {
                store.saveAnswer(demand.ownerId(), demand.conversation().id(),
                        message(demand, attempt, text, status, (System.nanoTime() - start) / 1_000_000),
                        attempt == null ? Set.of() : attempt.request().courseIds());
            }
        } catch (NotFoundException e) {
            log.debug("Conversation supprimée pendant la réponse");
            deleted = true;
        } catch (RuntimeException e) {
            log.error("Réponse non enregistrée", e);
            error = error("INTERNAL_ERROR", "La réponse n'a pas pu être enregistrée.");
        } finally {
            // Avant le dernier événement : la question suivante peut arriver aussitôt.
            running.remove(demand.conversation().id());
        }
        boolean watched = output.finish(error);
        if (!watched && !deleted && !stop.isRequested()) {
            UUID id = demand.conversation().id();
            notifications.add(new Notice(demand.ownerId(), "ANSWER:" + id, Notice.Kind.ANSWER, error != null,
                    error == null ? "L'assistant a répondu" : "L'assistant n'a pas pu répondre",
                    error == null ? demand.conversation().title() : String.valueOf(error.get("message")), "/assistant/" + id, null));
        }
    }

    private Attempt choose(Demand demand, List<Passage> found) {
        var request = demand.request();
        return switch (request.mode()) {
            case LOCAL -> local(demand, found, null);
            case CLOUD -> online(demand, found, router.model(demand.ownerId(), request.cloudModelId()),
                    request.wholeHistory(), null);
            case AUTOMATIC -> {
                boolean demanding = request.thinking() || AiRouter.isDemanding(demand.question());
                Attempt online = !demanding ? null : router.preferredModel(demand.ownerId())
                        .map(model -> online(demand, found, model, false, AiRouter.Reason.DEMANDING)).orElse(null);
                var route = router.automatic(demand.ownerId(), demanding,
                        online == null ? Set.of() : online.request().courseIds());
                yield route.cloud() == null || online == null ? local(demand, found, route.reason()) : online;
            }
        };
    }

    private Attempt local(Demand demand, List<Passage> found, AiRouter.Reason reason) {
        String name = demand.request().model();
        LocalModel model = name == null || name.isBlank() ? catalog.requireDefault(demand.ownerId()) : catalog.require(name);
        boolean thinking = model.thinks(demand.request().thinking());
        int maxCharacters = gateway.maxPromptCharacters(thinking);
        List<Passage> passages = PromptBuilder.fitting(found, maxCharacters);
        var prompt = prompts.prepare(demand.context(), demand.messages(), passages, maxCharacters);
        return new Attempt(new AiRequest(demand.ownerId(), AiTask.CHAT, model.name(), thinking, prompt.courseIds(),
                prompt.system(), prompt.messages()), passages, reason);
    }

    private Attempt online(Demand demand, List<Passage> found, CloudModel model, boolean wholeHistory,
            AiRouter.Reason reason) {
        int maxCharacters = gateway.maxOnlinePromptCharacters();
        List<Passage> passages = PromptBuilder.fitting(found, maxCharacters);
        var prompt = prompts.prepare(demand.context(),
                PromptBuilder.sendable(demand.messages(), model.providerId(), wholeHistory), passages, maxCharacters);
        return new Attempt(AiRequest.online(demand.ownerId(), AiTask.CHAT, model, prompt.courseIds(), prompt.system(),
                prompt.messages()), passages, reason);
    }

    private static String notAllowed(CloudNotAllowedException e) {
        String provider = e.model().provider();
        if (e.courses().stream().anyMatch(course -> course.title() == null)) {
            return "Rien n'a été envoyé. Cette conversation reprend un cours supprimé, qui ne peut plus être autorisé pour "
                    + provider + ". Commence une nouvelle conversation.";
        }
        return "Rien n'a été envoyé. " + (e.courses().size() == 1 ? "Ce cours n'est pas autorisé pour "
                : "Ces cours ne sont pas autorisés pour ") + provider + " : "
                + e.courses().stream().map(course -> "« " + course.title() + " »").collect(Collectors.joining(", ")) + ".";
    }

    private static Map<String, Object> error(String code, String message) {
        return Map.of("code", code, "message", message);
    }

    private List<Passage> find(Demand demand) {
        List<String> questions = demand.messages().stream().map(ConversationStore.StoredMessage::view)
                .filter(message -> message.role() == MessageView.Role.USER).map(MessageView::content).toList();
        var scope = new DocumentSearch.Scope(demand.conversation().courseId(), demand.conversation().subjectId());
        String question = questions.getLast();
        List<Passage> passages = search.search(demand.ownerId(), scope, question, MAX_PASSAGES);
        if (question.length() >= SHORT_QUESTION || questions.size() == 1) {
            return passages;
        }
        // « Et en pratique ? » n'a de sens qu'avec la question précédente, mais « C'est quoi un sémaphore ? » se suffit :
        // les deux recherches se partagent les places.
        String previous = questions.get(questions.size() - 2);
        List<Passage> followUp = search.search(demand.ownerId(), scope, previous + "\n" + question, MAX_PASSAGES);
        return Stream.concat(Stream.concat(passages.stream().limit(MAX_PASSAGES / 2), followUp.stream()), passages.stream())
                .distinct().limit(MAX_PASSAGES).toList();
    }

    /** {@code attempt} est nul si aucun passage n'a été trouvé : StudyHub a répondu sans modèle. */
    private static MessageView message(Demand demand, Attempt attempt, String text, MessageView.Status status,
            long durationMs) {
        MessageView.Origin origin = MessageView.Origin.GENERAL;
        List<SourceView> sources = List.of();
        if (demand.request().documents()) {
            List<Passage> passages = attempt == null ? List.of() : attempt.passages();
            Citations.Checked checked = Citations.check(text, passages.size());
            text = checked.text();
            boolean refused = checked.numbers().isEmpty() && text.contains(NOT_FOUND.substring(0, NOT_FOUND.length() - 1));
            origin = refused || passages.isEmpty() ? MessageView.Origin.NOT_FOUND : MessageView.Origin.DOCUMENTS;
            sources = IntStream.range(0, passages.size()).mapToObj(i -> {
                Passage passage = passages.get(i);
                return new SourceView(i + 1, checked.numbers().contains(i + 1), passage.documentId(), passage.title(),
                        passage.section(), passage.pageStart(), passage.pageEnd(), passage.content());
            }).toList();
        }
        CloudModel cloud = attempt == null ? null : attempt.request().cloud();
        return new MessageView(UUID.randomUUID(), MessageView.Role.ASSISTANT, text, status,
                attempt == null ? null : attempt.request().model(), attempt == null ? null : cloud != null,
                cloud == null ? null : new MessageView.Provider(cloud.providerId(), cloud.provider()),
                attempt == null ? null : attempt.reason(), durationMs, null, origin,
                attempt != null && !attempt.request().courseIds().isEmpty(), sources);
    }

    private static InvalidRequestException alreadyAnswering() {
        return new InvalidRequestException("Une réponse est déjà en cours dans cette conversation.");
    }

    /**
     * Réponse en cours, envoyée à toutes les pages qui la suivent. Une page fermée est oubliée, sans arrêter la
     * rédaction : seul {@code stop} l'arrête.
     */
    private static final class Output implements AiListener {

        private record Event(String name, Object data) {
        }

        private final StopSignal stop = new StopSignal();
        private final List<SseEmitter> followers = new CopyOnWriteArrayList<>();
        private final StringBuilder text = new StringBuilder();
        /** Dernière étape de la recherche, puis modèle choisi : une page qui arrive en route en a besoin. */
        private Event step;
        private Event route;
        private boolean thinkingAnnounced;
        /** Dernier événement, nul tant que la réponse n'est pas finie. */
        private Event end;

        synchronized SseEmitter follow() {
            // Sans limite ici : la passerelle a son propre délai entre deux morceaux de réponse.
            SseEmitter emitter = new SseEmitter(0L);
            emitter.onCompletion(() -> followers.remove(emitter));
            followers.add(emitter);
            if (step != null) {
                send(emitter, step);
            }
            if (route != null) {
                send(emitter, route);
            }
            if (!text.isEmpty()) {
                send(emitter, new Event("token", Map.of("text", text.toString())));
            } else if (thinkingAnnounced) {
                send(emitter, new Event("thinking", Map.of()));
            }
            if (end != null) {
                send(emitter, end);
                emitter.complete();
            }
            return emitter;
        }

        synchronized void route(Attempt attempt) {
            CloudModel cloud = attempt.request().cloud();
            thinkingAnnounced = false;
            route = new Event("route", Map.of("cloud", cloud != null, "name", cloud == null ? attempt.request().model() : cloud.provider()));
            send(route);
        }

        synchronized void step(String name) {
            step = new Event(name, Map.of());
            send(step);
        }

        @Override
        public synchronized void thinking() {
            if (!thinkingAnnounced) {
                thinkingAnnounced = true;
                send(new Event("thinking", Map.of()));
            }
        }

        @Override
        public synchronized void text(String part) {
            text.append(part);
            send(new Event("token", Map.of("text", part)));
        }

        /** {@code error} est nulle si tout s'est bien passé. Faux si plus aucune page ne suivait la réponse. */
        synchronized boolean finish(Map<String, Object> error) {
            end = error == null ? new Event("done", Map.of()) : new Event("error", error);
            send(end);
            boolean watched = !followers.isEmpty();
            followers.forEach(SseEmitter::complete);
            return watched;
        }

        private void send(Event event) {
            followers.forEach(emitter -> send(emitter, event));
        }

        private void send(SseEmitter emitter, Event event) {
            try {
                emitter.send(SseEmitter.event().name(event.name()).data(event.data()));
            } catch (IOException | IllegalStateException e) {
                followers.remove(emitter);
            }
        }
    }
}
