# ModelGateway : implémentation de référence

Code compilé et testé par `tools/verify-skills` contre un faux Ollama et un faux fournisseur cloud.

Sommaire : types, configuration, autorisation, passerelle, points à comprendre.

## Types

```java
// fichier: backend/src/main/java/fr/studyhub/ai/AiTask.java
package fr.studyhub.ai;

public enum AiTask { EXPLAIN, ANSWER_WITH_SOURCES, GENERATE_CONTENT, DEEP_REASONING }
```

```java
// fichier: backend/src/main/java/fr/studyhub/ai/AiMode.java
package fr.studyhub.ai;

public enum AiMode { LOCAL, AUTOMATIC, CLOUD }
```

```java
// fichier: backend/src/main/java/fr/studyhub/ai/DataScope.java
package fr.studyhub.ai;

import java.util.Set;
import java.util.UUID;

/** Déclare ce que contient le prompt. L'appelant doit choisir, il ne peut pas « oublier » les cours. */
public sealed interface DataScope {

    /** Tous les cours dont un extrait figure dans le prompt, historique compris. */
    record Courses(Set<UUID> ids) implements DataScope {
        public Courses {
            ids = Set.copyOf(ids);
            if (ids.isEmpty()) {
                throw new IllegalArgumentException("Aucun cours déclaré : utiliser userTextOnly() si c'est voulu");
            }
        }
    }

    /** Uniquement ce que l'utilisateur vient de taper, sans cours ni historique. */
    record UserTextOnly() implements DataScope {}

    static DataScope courses(Set<UUID> ids) {
        return new Courses(ids);
    }

    static DataScope userTextOnly() {
        return new UserTextOnly();
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/ai/AiRequest.java
package fr.studyhub.ai;

import java.util.Objects;
import java.util.UUID;

public record AiRequest(UUID ownerId, AiTask task, AiMode mode, DataScope scope, String system, String user) {
    public AiRequest {
        Objects.requireNonNull(ownerId);
        Objects.requireNonNull(task);
        Objects.requireNonNull(mode);
        Objects.requireNonNull(scope);
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/ai/CloudNotAllowedException.java
package fr.studyhub.ai;

import java.util.Set;
import java.util.UUID;

public class CloudNotAllowedException extends RuntimeException {

    private final Set<UUID> blockedCourses;

    CloudNotAllowedException(String reason, Set<UUID> blockedCourses) {
        super(reason);
        this.blockedCourses = Set.copyOf(blockedCourses);
    }

    /** Cours à nommer à l'utilisateur. Vide si le cloud n'est pas configuré. */
    public Set<UUID> blockedCourses() {
        return blockedCourses;
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/ai/AiUnavailableException.java
package fr.studyhub.ai;

public class AiUnavailableException extends RuntimeException {
    AiUnavailableException(AiTask task, Throwable cause) {
        super("Modèle indisponible pour la tâche " + task, cause);
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/ai/InvalidAiOutputException.java
package fr.studyhub.ai;

/** Le modèle a répondu, mais son JSON est illisible ou coupé. */
public class InvalidAiOutputException extends RuntimeException {
    InvalidAiOutputException(AiTask task, Throwable cause) {
        super("Réponse inexploitable pour la tâche " + task, cause);
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/ai/AiResult.java
package fr.studyhub.ai;

/** La valeur et son origine, pour que l'interface dise où la réponse a été produite. */
public record AiResult<T>(T value, boolean cloud, String model) {}
```

## Configuration

```java
// fichier: backend/src/main/java/fr/studyhub/ai/AiProperties.java
package fr.studyhub.ai;

import java.time.Duration;
import java.util.EnumSet;
import java.util.Map;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("studyhub.ai")
record AiProperties(@Min(1) int localConcurrency, @NotNull Duration localTimeout, @NotNull @Valid Cloud cloud,
                    @NotNull Map<AiTask, @Valid Task> tasks) {

    record Cloud(boolean enabled, String baseUrl, String apiKey, @NotNull Duration timeout) {
        // Un record affiche ses champs : sans ceci, la clé finirait dans un log
        @Override
        public String toString() {
            return "Cloud[enabled=" + enabled + ", baseUrl=" + baseUrl + "]";
        }
    }

    record Task(boolean preferCloud, @NotNull @Valid Local local, @Valid CloudModel cloud) {}

    record Local(@NotBlank String model, boolean thinking, @Min(2048) int contextTokens,
                 @Min(1) int maxOutputTokens, double temperature) {}

    record CloudModel(@NotBlank String model, @Min(1) int maxOutputTokens) {}

    AiProperties {
        var missing = EnumSet.allOf(AiTask.class);
        if (tasks != null) {
            missing.removeAll(tasks.keySet());
        }
        if (!missing.isEmpty()) {
            throw new IllegalArgumentException("Tâches IA non configurées : " + missing);
        }
    }
}
```

Une tâche oubliée bloque le démarrage au lieu d'échouer devant l'utilisateur.

Pour brancher un fournisseur, on ne change que la configuration :

```yaml
studyhub:
  ai:
    cloud: { enabled: true, base-url: "https://api.deepseek.com", api-key: "${STUDYHUB_CLOUD_API_KEY}", timeout: 2m }
    tasks:
      DEEP_REASONING:
        cloud: { model: "deepseek-v4-pro", max-output-tokens: 6000 }
```

## Autorisation

```sql
-- fichier: backend/src/main/resources/db/migration/V4__create_cloud_consent.sql
CREATE TABLE cloud_consent (
    course_id  uuid PRIMARY KEY,
    owner_id   uuid NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (course_id, owner_id) REFERENCES course (id, owner_id) ON DELETE CASCADE
);
```

```java
// fichier: backend/src/main/java/fr/studyhub/ai/CloudConsent.java
package fr.studyhub.ai;

import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class CloudConsent {

    private final JdbcClient jdbc;

    CloudConsent(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Cours du prompt sans autorisation. Lu en base à chaque envoi : un retrait agit aussitôt. */
    Set<UUID> blocked(UUID ownerId, DataScope scope) {
        return switch (scope) {
            case DataScope.UserTextOnly ignored -> Set.of();
            case DataScope.Courses courses -> {
                var blocked = new HashSet<>(courses.ids());
                jdbc.sql("SELECT course_id FROM cloud_consent WHERE owner_id = :owner AND course_id IN (:courses)")
                        .param("owner", ownerId)
                        .param("courses", courses.ids())
                        .query(UUID.class)
                        .list()
                        .forEach(blocked::remove);
                yield blocked;
            }
        };
    }
}
```

## Passerelle

```java
// fichier: backend/src/main/java/fr/studyhub/ai/CloudModelConfig.java
package fr.studyhub.ai;

import org.springframework.ai.openai.OpenAiChatModel;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConditionalOnProperty(name = "studyhub.ai.cloud.enabled", havingValue = "true")
class CloudModelConfig {

    @Bean
    OpenAiChatModel cloudChatModel(AiProperties properties) {
        var cloud = properties.cloud();
        return OpenAiChatModel.builder()
                .options(OpenAiChatOptions.builder()
                        .baseUrl(cloud.baseUrl())
                        .apiKey(cloud.apiKey())
                        .timeout(cloud.timeout())
                        .maxRetries(1)
                        .build())
                .build();
    }
}
```

On dépend de `spring-ai-openai` et non de son starter : le starter réclame une clé au démarrage même quand le cloud est désactivé.

```java
// fichier: backend/src/main/java/fr/studyhub/ai/ModelGateway.java
package fr.studyhub.ai;

import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;

import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.client.ChatClient.ChatClientRequestSpec;
import org.springframework.ai.ollama.OllamaChatModel;
import org.springframework.ai.ollama.api.OllamaChatOptions;
import org.springframework.ai.openai.OpenAiChatModel;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;
import tools.jackson.core.JacksonException;

@Service
public class ModelGateway {

    enum Target { LOCAL, CLOUD }

    private final AiProperties properties;
    private final CloudConsent consent;
    private final OllamaChatModel local;
    private final ObjectProvider<OpenAiChatModel> cloud;
    private final Semaphore localSlots;

    ModelGateway(AiProperties properties, CloudConsent consent, OllamaChatModel local,
                 ObjectProvider<OpenAiChatModel> cloud) {
        this.properties = properties;
        this.consent = consent;
        this.local = local;
        this.cloud = cloud;
        this.localSlots = new Semaphore(properties.localConcurrency(), true);
    }

    /** Réponse structurée. Le schéma garantit la forme, pas le sens : l'appelant valide ensuite. */
    public <T> AiResult<T> generate(AiRequest request, Class<T> type) {
        var task = properties.tasks().get(request.task());
        if (route(request) == Target.CLOUD) {
            return new AiResult<>(guarded(request, () -> cloudPrompt(request).call().entity(type)),
                    true, task.cloud().model());
        }
        localSlots.acquireUninterruptibly();
        try {
            return new AiResult<>(guarded(request, () -> localPrompt(request).call()
                    .entity(type, spec -> spec.useProviderStructuredOutput())), false, task.local().model());
        } finally {
            localSlots.release();
        }
    }

    /** Texte au fil de l'eau. Annuler l'abonnement libère la place et coupe la génération. */
    public Flux<String> stream(AiRequest request) {
        if (route(request) == Target.CLOUD) {
            return Flux.defer(() -> cloudPrompt(request).stream().content())
                    .timeout(properties.cloud().timeout())
                    .onErrorMap(error -> new AiUnavailableException(request.task(), error));
        }
        var slot = Mono.fromCallable(() -> {
            localSlots.acquire();
            return localSlots;
        }).subscribeOn(Schedulers.boundedElastic());
        return Flux.usingWhen(slot,
                        acquired -> localPrompt(request).stream().content().timeout(properties.localTimeout()),
                        acquired -> Mono.fromRunnable(acquired::release))
                .onErrorMap(error -> new AiUnavailableException(request.task(), error));
    }

    private Target route(AiRequest request) {
        var task = properties.tasks().get(request.task());
        boolean configured = properties.cloud().enabled() && task.cloud() != null;
        return switch (request.mode()) {
            case LOCAL -> Target.LOCAL;
            case AUTOMATIC -> configured && task.preferCloud()
                    && request.scope() instanceof DataScope.Courses
                    && consent.blocked(request.ownerId(), request.scope()).isEmpty() ? Target.CLOUD : Target.LOCAL;
            case CLOUD -> {
                if (!configured) {
                    throw new CloudNotAllowedException("Aucun modèle cloud configuré pour " + request.task(), Set.of());
                }
                var blocked = consent.blocked(request.ownerId(), request.scope());
                if (!blocked.isEmpty()) {
                    throw new CloudNotAllowedException("Un cours du prompt n'est pas autorisé", blocked);
                }
                yield Target.CLOUD;
            }
        };
    }

    private ChatClientRequestSpec localPrompt(AiRequest request) {
        var model = properties.tasks().get(request.task()).local();
        var options = OllamaChatOptions.builder()
                .model(model.model())
                .numCtx(model.contextTokens())
                .numPredict(model.maxOutputTokens())
                .temperature(model.temperature());
        return withText(ChatClient.create(local).prompt()
                .options(model.thinking() ? options.enableThinking() : options.disableThinking()), request);
    }

    private ChatClientRequestSpec cloudPrompt(AiRequest request) {
        var model = properties.tasks().get(request.task()).cloud();
        return withText(ChatClient.create(cloud.getObject()).prompt()
                .options(OpenAiChatOptions.builder()
                        .model(model.model())
                        .maxTokens(model.maxOutputTokens())), request);
    }

    /** Texte passé en paramètre : les accolades d'un cours (C, JSON, LaTeX) ne sont pas lues comme un gabarit. */
    private static ChatClientRequestSpec withText(ChatClientRequestSpec spec, AiRequest request) {
        return spec.system(s -> s.text("{system}").param("system", request.system()))
                .user(u -> u.text("{user}").param("user", request.user()));
    }

    private static <T> T guarded(AiRequest request, Supplier<T> call) {
        try {
            return call.get();
        } catch (RuntimeException error) {
            for (Throwable cause = error; cause != null; cause = cause.getCause()) {
                if (cause instanceof JacksonException) {
                    throw new InvalidAiOutputException(request.task(), error);
                }
            }
            throw new AiUnavailableException(request.task(), error);
        }
    }
}
```

## Points à comprendre

- **Un message de conversation porte les cours de tout le prompt de son tour**, pas seulement les sources qu'il cite. Une réponse sur le cours A écrite avec le cours B dans l'historique peut reprendre B : elle porte A et B, et `DataScope` les reprend au tour suivant. Garde cette trace quand un cours est supprimé, sinon son ancien contenu paraîtrait sans propriétaire et pourrait partir.
- **Deux erreurs distinctes.** `AI_UNAVAILABLE` : le modèle ne répond pas, propose de réessayer plus tard. `AI_INVALID_OUTPUT` : il a répondu un JSON illisible ou coupé, souvent faute de jetons de sortie. Les confondre envoie l'utilisateur redémarrer Ollama pour rien.
- **`CLOUD_NOT_ALLOWED` nomme les cours bloquants** et propose trois sorties : continuer en local, autoriser ces cours, ou envoyer sans l'historique. L'application ne choisit pas à la place de l'utilisateur.
- **AUTOMATIQUE et texte libre.** Sans cours déclaré, AUTOMATIQUE reste en local : l'utilisateur n'a rien autorisé pour ce texte. En CLOUD, il l'a demandé lui-même.
- **Le sémaphore** reflète `OLLAMA_NUM_PARALLEL`, qui vaut 1 par défaut. Sans lui, dix demandes attendent dans Ollama et expirent toutes.
- **Thinking coupé pour le JSON.** La documentation de Spring AI signale des limites entre sortie structurée native et raisonnement sur Ollama.
- **Côté cloud**, le schéma est décrit dans le prompt, car tous les fournisseurs compatibles n'acceptent pas la version imposée. Certains exigent `maxCompletionTokens` au lieu de `maxTokens` : à vérifier au branchement.
- **Délai de `generate()` en local** : il dépend du client HTTP. Règle `spring.http.clients.read-timeout` au-dessus de la génération la plus longue mesurée.
- **Journal** : l'écriture de `ai_call` se place ici, après la réponse, avec les jetons lus dans `ChatResponse.getMetadata().getUsage()`.
