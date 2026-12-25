package fr.studyhub.ai;

import java.math.BigDecimal;
import java.net.ConnectException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;

import fr.studyhub.shared.AiException;

import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.ollama.OllamaChatModel;
import org.springframework.ai.ollama.api.OllamaChatOptions;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClientResponseException;

/** Seul point de passage vers un modèle. Aucun cours ne quitte l'ordinateur sans passer par {@code generateOnline}. */
@Service
public class ModelGateway {

    private static final int CHARACTERS_PER_TOKEN = 3;

    private final OllamaChatModel ollama;
    private final AiProperties properties;
    private final AiCallLog log;
    private final CloudStore cloud;
    private final CloudKeys keys;
    private final CloudClient client;
    private final AiRouter router;

    /** Une génération à la fois : deux modèles ne tiennent pas ensemble sur la carte graphique. */
    private final Semaphore turn = new Semaphore(1, true);

    ModelGateway(OllamaChatModel ollama, AiProperties properties, AiCallLog log, CloudStore cloud, CloudKeys keys,
            CloudClient client, AiRouter router) {
        this.ollama = ollama;
        this.properties = properties;
        this.log = log;
        this.cloud = cloud;
        this.keys = keys;
        this.client = client;
        this.router = router;
    }

    /** Nombre approximatif de caractères que l'on peut envoyer, en gardant la place de la réponse. */
    public int maxPromptCharacters(boolean thinking) {
        return maxPromptCharacters(thinking, false);
    }

    /** {@code structured} : la réponse suit un schéma, et demande plus de place. */
    public int maxPromptCharacters(boolean thinking, boolean structured) {
        // En français, un jeton représente au moins trois caractères dans la plupart des textes.
        return CHARACTERS_PER_TOKEN * (properties.contextTokens() - properties.outputTokens(thinking, structured));
    }

    /** Même chose pour un modèle en ligne. La limite protège surtout la dépense. */
    public int maxOnlinePromptCharacters() {
        return CHARACTERS_PER_TOKEN * properties.cloud().maxPromptTokens();
    }

    /**
     * Rédige une réponse et la transmet au fil de l'eau. Bloque jusqu'à la fin : à ne pas appeler dans une
     * transaction. Une exception du destinataire arrête la génération.
     */
    public AiResult generate(AiRequest request, StopSignal stop, AiListener listener) {
        if (request.cloud() != null) {
            return generateOnline(request, stop, listener);
        }
        long start = System.nanoTime();
        ChatResponse last = null;
        String outcome = "FAILED";
        try {
            if (waitForTurn(stop)) {
                try {
                    last = stream(request, stop, listener);
                } finally {
                    turn.release();
                }
            }
            outcome = stop.isRequested() ? "STOPPED" : "COMPLETE";
            return result(last, stop.isRequested(), Duration.ofNanos(System.nanoTime() - start));
        } finally {
            Duration duration = Duration.ofNanos(System.nanoTime() - start);
            log.record(request, outcome, result(last, false, duration));
        }
    }

    /**
     * Seul endroit d'où une demande part sur Internet. Contrôle, dans l'ordre, l'autorisation de chaque cours, le
     * plafond du mois, puis l'écriture au journal. Un seul manque, et rien ne part.
     */
    private AiResult generateOnline(AiRequest request, StopSignal stop, AiListener listener) {
        if (request.format() != null) {
            throw new IllegalArgumentException("Le format imposé n'est prévu que pour un modèle local");
        }
        // Relu en base : le modèle a pu être supprimé depuis le choix.
        CloudModel model = router.model(request.ownerId(), request.cloud().id());
        var blocked = cloud.blocked(request.ownerId(), model.providerId(), request.courseIds());
        if (!blocked.isEmpty()) {
            throw new CloudNotAllowedException(model, blocked);
        }
        if (cloud.spentThisMonth(request.ownerId()).compareTo(cloud.settings(request.ownerId()).monthlyLimit()) >= 0) {
            throw AiException.cloud("Le plafond de dépense du mois est atteint. Tu peux le changer dans Paramètres, IA en ligne.", null);
        }
        var credentials = cloud.credentials(request.ownerId(), model.providerId());
        String key = keys.decrypt(credentials.encryptedKey(), model.provider());
        long promptTokens = tokens(request.messages().stream().mapToLong(message -> message.text().length()).sum()
                + (request.system() == null ? 0 : request.system().length()));
        UUID trace = log.sending(request, model.cost(promptTokens, 0));

        long start = System.nanoTime();
        AtomicLong received = new AtomicLong();
        CloudClient.Usage usage = null;
        String outcome = "FAILED";
        boolean refused = false;
        try {
            usage = client.stream(model, credentials.baseUrl(), key, request, stop, new AiListener() {
                @Override
                public void thinking() {
                    listener.thinking();
                }

                @Override
                public void text(String part) {
                    received.addAndGet(part.length());
                    listener.text(part);
                }
            });
            outcome = stop.isRequested() ? "STOPPED" : "COMPLETE";
            return online(usage, stop.isRequested(), start);
        } catch (AiException e) {
            refused = e.getCause() instanceof CloudClient.Refusal;
            throw e;
        } finally {
            boolean measured = usage != null && usage.promptTokens() != null;
            BigDecimal cost = refused ? BigDecimal.ZERO : measured
                    ? model.cost(usage.promptTokens(), usage.outputTokens())
                    : model.cost(promptTokens, tokens(received.get()));
            log.sent(trace, outcome, online(usage, false, start), cost, !measured && !refused);
        }
    }

    private static long tokens(long characters) {
        return Math.ceilDiv(characters, CHARACTERS_PER_TOKEN);
    }

    private static AiResult online(CloudClient.Usage usage, boolean stopped, long start) {
        Duration duration = Duration.ofNanos(System.nanoTime() - start);
        return new AiResult(stopped, usage != null && usage.truncated(), duration, Duration.ZERO, duration,
                usage == null ? null : usage.promptTokens(), usage == null ? null : usage.outputTokens());
    }

    /** Faux si l'arrêt a été demandé pendant l'attente. */
    private boolean waitForTurn(StopSignal stop) {
        try {
            while (!stop.isRequested()) {
                if (turn.tryAcquire(200, TimeUnit.MILLISECONDS)) {
                    return true;
                }
            }
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw AiException.failed(e);
        }
    }

    private ChatResponse stream(AiRequest request, StopSignal stop, AiListener listener) {
        ChatResponse last = null;
        // Fermer le flux coupe la connexion, ce qui arrête aussi le calcul dans Ollama.
        try (Stream<ChatResponse> parts = ollama.stream(prompt(request))
                .timeout(properties.timeout())
                .onErrorMap(e -> translate(request.model(), e))
                .takeUntilOther(stop.asMono())
                .toStream(1)) {
            for (var iterator = parts.iterator(); iterator.hasNext();) {
                last = iterator.next();
                if (last.getResult() == null) {
                    continue;
                }
                AssistantMessage message = last.getResult().getOutput();
                if (message.getText() != null && !message.getText().isEmpty()) {
                    listener.text(message.getText());
                } else if (!message.getReasoning().isEmpty()) {
                    listener.thinking();
                }
            }
        }
        return last;
    }

    private Prompt prompt(AiRequest request) {
        List<Message> messages = new ArrayList<>();
        if (request.system() != null) {
            messages.add(new SystemMessage(request.system()));
        }
        for (AiRequest.Message message : request.messages()) {
            messages.add(message.fromUser() ? new UserMessage(message.text()) : new AssistantMessage(message.text()));
        }
        var options = OllamaChatOptions.builder()
                .model(request.model())
                .numCtx(properties.contextTokens())
                .numPredict(properties.outputTokens(request.thinking(), request.format() != null))
                .temperature(request.format() == null ? 0.3 : 0.0);
        if (request.format() != null) {
            options.format(request.format());
        }
        return new Prompt(messages, (request.thinking() ? options.enableThinking() : options.disableThinking()).build());
    }

    private static AiResult result(ChatResponse last, boolean stopped, Duration duration) {
        if (last == null || !Boolean.TRUE.equals(last.getMetadata().get("done"))) {
            return new AiResult(stopped, false, duration, Duration.ZERO, Duration.ZERO, null, null);
        }
        var metadata = last.getMetadata();
        boolean truncated = last.getResult() != null
                && "length".equalsIgnoreCase(last.getResult().getMetadata().getFinishReason());
        return new AiResult(stopped, truncated, duration,
                metadata.getOrDefault("load-duration", Duration.ZERO),
                metadata.getOrDefault("eval-duration", Duration.ZERO),
                metadata.getUsage().getPromptTokens(), metadata.getUsage().getCompletionTokens());
    }

    private static AiException translate(String model, Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof ConnectException) {
                return AiException.unavailable(error);
            }
            if (cause instanceof WebClientResponseException.NotFound) {
                return AiException.missing(model);
            }
        }
        return AiException.failed(error);
    }
}
