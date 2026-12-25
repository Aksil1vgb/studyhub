package fr.studyhub.ai;

import java.math.BigDecimal;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.shared.InvalidRequestException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Réglages de l'IA en ligne. Une clé enregistrée n'est jamais renvoyée. */
@Tag(name = "IA en ligne")
@RestController
@RequestMapping("/api/cloud")
class CloudController {

    private static final int CALLS_SHOWN = 200;
    /** Un serveur de cet ordinateur n'a pas besoin de HTTPS. Partout ailleurs, la clé et les cours circuleraient en clair. */
    private static final Set<String> THIS_COMPUTER = Set.of("localhost", "127.0.0.1", "host.docker.internal");

    record ProviderView(UUID id, String name, String baseUrl, List<CloudModel> models, List<UUID> courseIds) {
    }

    /** {@code cloudModelId} est nul si aucun modèle en ligne n'est ajouté. Montants en dollars. */
    record Overview(AiMode mode, UUID cloudModelId, BigDecimal monthlyLimit, BigDecimal spentThisMonth,
            List<ProviderView> providers) {
    }

    record NewProvider(
            @NotBlank(message = "Donne un nom au fournisseur.") @Size(max = 100, message = "100 caractères au maximum.") String name,
            @NotBlank(message = "Indique l'adresse de l'API.") @Size(max = 500, message = "500 caractères au maximum.") String baseUrl,
            @NotBlank(message = "Colle ta clé d'API.") @Size(max = 1000, message = "Cette clé est trop longue.") String apiKey) {
    }

    /** {@code apiKey} vide : la clé enregistrée est gardée. */
    record ProviderChange(
            @NotBlank(message = "Donne un nom au fournisseur.") @Size(max = 100, message = "100 caractères au maximum.") String name,
            @Size(max = 1000, message = "Cette clé est trop longue.") String apiKey) {
    }

    record ModelRequest(
            @NotBlank(message = "Indique le nom du modèle.") @Size(max = 200, message = "200 caractères au maximum.") String name,
            @NotNull(message = "Indique le prix, ou 0.") @DecimalMin(value = "0", message = "Le prix ne peut pas être négatif.") @DecimalMax(value = "10000", message = "Ce prix semble faux.") BigDecimal inputPrice,
            @NotNull(message = "Indique le prix, ou 0.") @DecimalMin(value = "0", message = "Le prix ne peut pas être négatif.") @DecimalMax(value = "10000", message = "Ce prix semble faux.") BigDecimal outputPrice) {
    }

    record SettingsRequest(@NotNull(message = "Choisis un mode.") AiMode mode, UUID cloudModelId,
            @NotNull(message = "Indique un plafond.") @DecimalMin(value = "0", message = "Le plafond ne peut pas être négatif.") @DecimalMax(value = "10000", message = "Ce plafond est trop élevé.") BigDecimal monthlyLimit) {
    }

    private final CloudStore store;
    private final CloudKeys keys;
    private final CloudClient client;
    private final CurrentUser currentUser;

    CloudController(CloudStore store, CloudKeys keys, CloudClient client, CurrentUser currentUser) {
        this.store = store;
        this.keys = keys;
        this.client = client;
        this.currentUser = currentUser;
    }

    @Operation(summary = "Fournisseurs, modèles, autorisations et dépense du mois. Les clés ne sont jamais renvoyées")
    @GetMapping
    Overview overview() {
        UUID ownerId = currentUser.id();
        var settings = store.settings(ownerId);
        List<CloudModel> models = store.models(ownerId);
        // Un modèle supprimé ou absent après une restauration est remplacé par le premier.
        UUID chosen = models.stream().map(CloudModel::id).filter(id -> id.equals(settings.cloudModelId())).findFirst()
                .or(() -> models.stream().map(CloudModel::id).findFirst()).orElse(null);
        return new Overview(chosen == null ? AiMode.LOCAL : settings.mode(), chosen, settings.monthlyLimit(),
                store.spentThisMonth(ownerId), store.providers(ownerId).stream()
                        .map(provider -> new ProviderView(provider.id(), provider.name(), provider.baseUrl(),
                                models.stream().filter(model -> model.providerId().equals(provider.id())).toList(),
                                store.allowedCourses(ownerId, provider.id())))
                        .toList());
    }

    @Operation(summary = "Modifie le mode, le modèle proposé et le plafond du mois")
    @PutMapping("/settings")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void saveSettings(@Valid @RequestBody SettingsRequest body) {
        if (body.mode() != AiMode.LOCAL && (body.cloudModelId() == null
                || store.model(currentUser.id(), body.cloudModelId()).isEmpty())) {
            throw new InvalidRequestException("Ajoute d'abord un modèle en ligne.");
        }
        store.saveSettings(currentUser.id(),
                new CloudStore.Settings(body.mode(), body.cloudModelId(), body.monthlyLimit()));
    }

    @Operation(summary = "Ajoute un fournisseur et sa clé")
    @PostMapping("/providers")
    @ResponseStatus(HttpStatus.CREATED)
    CloudStore.Provider addProvider(@Valid @RequestBody NewProvider body) {
        String name = freeName(body.name(), null);
        UUID id = store.addProvider(currentUser.id(), name, address(body.baseUrl()), keys.encrypt(key(body.apiKey())));
        return store.provider(currentUser.id(), id);
    }

    @Operation(summary = "Modifie un fournisseur")
    @PutMapping("/providers/{id}")
    CloudStore.Provider updateProvider(@PathVariable UUID id, @Valid @RequestBody ProviderChange body) {
        store.provider(currentUser.id(), id);
        boolean sameKey = body.apiKey() == null || body.apiKey().isBlank();
        store.updateProvider(currentUser.id(), id, freeName(body.name(), id),
                sameKey ? null : keys.encrypt(key(body.apiKey())));
        return store.provider(currentUser.id(), id);
    }

    /** Efface aussi sa clé, ses modèles et ses autorisations. Le journal reste. */
    @Operation(summary = "Supprime un fournisseur, sa clé et ses autorisations")
    @DeleteMapping("/providers/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteProvider(@PathVariable UUID id) {
        store.deleteProvider(currentUser.id(), id);
    }

    /** Demande au fournisseur le nom de ses modèles. Seule la clé est envoyée. */
    @Operation(summary = "Modèles que propose le fournisseur")
    @GetMapping("/providers/{id}/available-models")
    List<String> availableModels(@PathVariable UUID id) {
        var provider = store.provider(currentUser.id(), id);
        var credentials = store.credentials(currentUser.id(), id);
        return client.models(provider.name(), credentials.baseUrl(),
                keys.decrypt(credentials.encryptedKey(), provider.name()));
    }

    @Operation(summary = "Ajoute ou modifie un modèle en ligne et ses prix")
    @PostMapping("/providers/{id}/models")
    @ResponseStatus(HttpStatus.CREATED)
    CloudModel saveModel(@PathVariable UUID id, @Valid @RequestBody ModelRequest body) {
        store.provider(currentUser.id(), id);
        UUID model = store.saveModel(currentUser.id(), id, body.name().strip(), body.inputPrice(), body.outputPrice());
        return store.model(currentUser.id(), model).orElseThrow();
    }

    @Operation(summary = "Retire un modèle en ligne")
    @DeleteMapping("/models/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteModel(@PathVariable UUID id) {
        store.deleteModel(currentUser.id(), id);
    }

    /** Autorise l'envoi de ce cours à ce fournisseur : titre, description, documents et échanges avec l'assistant. */
    @Operation(summary = "Autorise l'envoi d'un cours à ce fournisseur")
    @PutMapping("/providers/{id}/courses/{courseId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void allow(@PathVariable UUID id, @PathVariable UUID courseId) {
        store.allow(currentUser.id(), id, courseId);
    }

    @Operation(summary = "Retire cette autorisation")
    @DeleteMapping("/providers/{id}/courses/{courseId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void withdraw(@PathVariable UUID id, @PathVariable UUID courseId) {
        store.withdraw(currentUser.id(), id, courseId);
    }

    /** Les derniers envois en ligne, sans leur contenu. */
    @Operation(summary = "Journal des envois en ligne")
    @GetMapping("/calls")
    List<CloudStore.Call> calls() {
        return store.calls(currentUser.id(), CALLS_SHOWN);
    }

    private String freeName(String name, UUID except) {
        String stripped = name.strip();
        if (store.nameTaken(currentUser.id(), stripped, except)) {
            throw new InvalidRequestException("Tu as déjà un fournisseur de ce nom.");
        }
        return stripped;
    }

    private static String key(String key) {
        String stripped = key.strip();
        // Un retour à la ligne ou un accent dans un en-tête ferait échouer chaque appel sans explication.
        if (!stripped.chars().allMatch(c -> c > ' ' && c < 127)) {
            throw new InvalidRequestException("Cette clé contient un espace ou un caractère inattendu. Copie-la à nouveau.");
        }
        return stripped;
    }

    private static String address(String text) {
        try {
            URI uri = new URI(text.strip().replaceAll("/+$", ""));
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
            boolean secure = "https".equalsIgnoreCase(uri.getScheme())
                    || "http".equalsIgnoreCase(uri.getScheme()) && THIS_COMPUTER.contains(host);
            if (secure && !host.isEmpty() && uri.getUserInfo() == null && uri.getQuery() == null
                    && uri.getFragment() == null) {
                return uri.toString();
            }
        } catch (URISyntaxException e) {
            // Même message que pour une adresse refusée.
        }
        throw new InvalidRequestException("Cette adresse ne convient pas. Elle doit commencer par https://.");
    }
}
