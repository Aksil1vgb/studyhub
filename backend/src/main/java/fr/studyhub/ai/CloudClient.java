package fr.studyhub.ai;

import java.net.ConnectException;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeoutException;
import java.util.stream.Stream;

import fr.studyhub.shared.AiException;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.reactive.JdkClientHttpConnector;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Parle à un fournisseur en ligne par l'API « chat completions » d'OpenAI, que la plupart acceptent. N'est appelé que
 * par {@link ModelGateway}, qui a déjà vérifié les autorisations, et pour lire la liste des modèles.
 */
@Component
class CloudClient {

    /** Nombres nuls si le fournisseur ne les a pas donnés, par exemple après un arrêt. */
    record Usage(Integer promptTokens, Integer outputTokens, boolean truncated) {
    }

    /** Réglages que certains fournisseurs refusent. Appris de leur refus, qui ne coûte rien. */
    private record Dialect(String maxTokens, boolean usageOption) {
        static final Dialect USUAL = new Dialect("max_tokens", true);
    }

    /** Cause d'une demande refusée d'emblée, donc non facturée. */
    static final class Refusal extends RuntimeException {
        private Refusal(int status) {
            super("Erreur HTTP " + status);
        }
    }

    private static final ParameterizedTypeReference<ServerSentEvent<String>> EVENTS = new ParameterizedTypeReference<>() {
    };
    private static final int MAX_MODELS = 500;

    private final WebClient http;
    private final JsonMapper json;
    private final AiProperties.Cloud properties;
    private final Map<String, Dialect> dialects = new ConcurrentHashMap<>();

    CloudClient(JsonMapper json, AiProperties properties) {
        this.json = json;
        this.properties = properties.cloud();
        // Une redirection enverrait un cours à une adresse qui n'a pas été autorisée.
        this.http = WebClient.builder().clientConnector(new JdkClientHttpConnector(HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).followRedirects(HttpClient.Redirect.NEVER)
                .connectTimeout(Duration.ofSeconds(10)).build())).build();
    }

    List<String> models(String provider, String baseUrl, String key) {
        try {
            String body = http.get().uri(baseUrl + "/models").header(HttpHeaders.AUTHORIZATION, "Bearer " + key)
                    .retrieve().bodyToMono(String.class).block(Duration.ofSeconds(20));
            List<String> names = new ArrayList<>();
            json.readTree(body == null ? "{}" : body).path("data")
                    .forEach(model -> names.add(model.path("id").asString("").replaceFirst("^models/", "")));
            return names.stream().filter(name -> !name.isEmpty()).distinct().sorted().limit(MAX_MODELS).toList();
        } catch (WebClientResponseException e) {
            throw AiException.cloud("%s n'a pas donné sa liste de modèles (erreur %d). Vérifie la clé, ou écris le nom du modèle toi-même."
                    .formatted(provider, e.getStatusCode().value()), null);
        } catch (RuntimeException e) {
            throw translate(provider, null, e);
        }
    }

    /** Bloque jusqu'à la fin de la réponse. */
    Usage stream(CloudModel model, String baseUrl, String key, AiRequest request, StopSignal stop, AiListener listener) {
        while (true) {
            Dialect dialect = dialects.getOrDefault(baseUrl, Dialect.USUAL);
            try {
                return stream(dialect, model, baseUrl, key, request, stop, listener);
            } catch (WebClientResponseException e) {
                Dialect other = adapt(dialect, e);
                if (other.equals(dialect)) {
                    throw translate(model.provider(), model.name(), e);
                }
                dialects.put(baseUrl, other);
            } catch (AiException e) {
                throw e;
            } catch (RuntimeException e) {
                throw translate(model.provider(), model.name(), e);
            }
        }
    }

    private static Dialect adapt(Dialect dialect, WebClientResponseException refusal) {
        int status = refusal.getStatusCode().value();
        String body = refusal.getResponseBodyAsString();
        if (status == 400 || status == 422) {
            if (dialect.usageOption() && body.contains("stream_options")) {
                return new Dialect(dialect.maxTokens(), false);
            }
            if (dialect.maxTokens().equals("max_tokens") && body.contains("max_completion_tokens")) {
                return new Dialect("max_completion_tokens", dialect.usageOption());
            }
        }
        return dialect;
    }

    private Usage stream(Dialect dialect, CloudModel model, String baseUrl, String key, AiRequest request,
            StopSignal stop, AiListener listener) {
        Integer promptTokens = null;
        Integer outputTokens = null;
        String end = null;
        try (Stream<ServerSentEvent<String>> events = http.post().uri(baseUrl + "/chat/completions")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + key)
                .contentType(MediaType.APPLICATION_JSON).accept(MediaType.TEXT_EVENT_STREAM)
                .bodyValue(json.writeValueAsString(body(dialect, model.name(), request)))
                .retrieve().onStatus(status -> !status.is2xxSuccessful(), ClientResponse::createException)
                .bodyToFlux(EVENTS)
                .timeout(properties.timeout())
                .takeUntilOther(stop.asMono())
                .toStream(1)) {
            for (var iterator = events.iterator(); iterator.hasNext();) {
                String data = iterator.next().data();
                if (data == null || data.isBlank()) {
                    continue;
                }
                if (data.strip().equals("[DONE]")) {
                    end = end == null ? "stop" : end;
                    continue;
                }
                JsonNode part = json.readTree(data);
                if (part.hasNonNull("error")) {
                    throw AiException.cloud(model.provider() + " a interrompu la réponse. Réessaie.", null);
                }
                if (part.path("usage").hasNonNull("completion_tokens")) {
                    promptTokens = part.path("usage").path("prompt_tokens").asInt(0);
                    outputTokens = part.path("usage").path("completion_tokens").asInt(0);
                }
                JsonNode choice = part.path("choices").path(0);
                if (choice.hasNonNull("finish_reason")) {
                    end = choice.path("finish_reason").asString();
                }
                read(choice.path("delta"), listener);
            }
        }
        if (end == null && !stop.isRequested()) {
            throw AiException.cloud("La réponse de " + model.provider() + " a été coupée. Réessaie.", null);
        }
        return new Usage(promptTokens, outputTokens, "length".equals(end));
    }

    private static void read(JsonNode delta, AiListener listener) {
        JsonNode content = delta.path("content");
        if (content.isArray()) {
            for (JsonNode piece : content) {
                if (piece.path("type").asString("").equals("text")) {
                    text(piece.path("text").asString(""), listener);
                } else {
                    listener.thinking();
                }
            }
        } else if (content.isString() && !content.asString().isEmpty()) {
            text(content.asString(), listener);
        } else if (!delta.path("reasoning_content").asString("").isEmpty()
                || !delta.path("reasoning").asString("").isEmpty()) {
            listener.thinking();
        }
    }

    private static void text(String text, AiListener listener) {
        if (!text.isEmpty()) {
            listener.text(text);
        }
    }

    /** Sans température : plusieurs modèles récents refusent ce réglage. */
    private Map<String, Object> body(Dialect dialect, String model, AiRequest request) {
        List<Map<String, String>> messages = new ArrayList<>();
        if (request.system() != null) {
            messages.add(Map.of("role", "system", "content", request.system()));
        }
        request.messages().forEach(message -> messages.add(
                Map.of("role", message.fromUser() ? "user" : "assistant", "content", message.text())));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", model);
        body.put("messages", messages);
        body.put("stream", true);
        body.put(dialect.maxTokens(), properties.maxOutputTokens());
        if (dialect.usageOption()) {
            body.put("stream_options", Map.of("include_usage", true));
        }
        return body;
    }

    /** Le corps d'un refus peut répéter la demande : il n'est ni affiché ni écrit dans les journaux. */
    private static AiException translate(String provider, String model, RuntimeException error) {
        if (error instanceof WebClientResponseException refusal) {
            int status = refusal.getStatusCode().value();
            return AiException.cloud(switch (status) {
                case 401, 403 -> "%s refuse ta clé. Vérifie-la dans Paramètres, IA en ligne.".formatted(provider);
                case 402 -> "Ton compte %s n'a plus de crédit.".formatted(provider);
                case 404 -> "%s ne connaît pas le modèle « %s ».".formatted(provider, model);
                case 429 -> "%s refuse pour l'instant : trop de demandes, ou crédit épuisé.".formatted(provider);
                default -> status >= 500 ? "%s est en panne (erreur %d). Réessaie plus tard.".formatted(provider, status)
                        : "%s a refusé la demande (erreur %d). Vérifie le nom du modèle.".formatted(provider, status);
            }, new Refusal(status));
        }
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof ConnectException || cause instanceof UnknownHostException
                    || cause instanceof HttpConnectTimeoutException) {
                return AiException.cloud(provider + " est injoignable. Vérifie ta connexion à Internet.", error);
            }
            if (cause instanceof TimeoutException) {
                return AiException.cloud(provider + " ne répond plus. Réessaie.", error);
            }
            if (cause instanceof JacksonException) {
                return AiException.cloud("La réponse de " + provider + " est illisible. Son adresse est-elle la bonne ?", null);
            }
        }
        return AiException.cloud(provider + " n'a pas pu répondre. Réessaie.", error);
    }
}
