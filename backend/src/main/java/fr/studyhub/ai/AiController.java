package fr.studyhub.ai;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.shared.AiException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Modèles locaux")
@RestController
@RequestMapping("/api/ai")
class AiController {

    /** Si {@code available} est faux, {@code problem} dit quoi faire et {@code models} est vide. */
    record Status(boolean available, String problem, String version, String defaultModel, List<LocalModel> models) {
    }

    record DefaultModelRequest(@NotBlank(message = "Choisis un modèle.") String model) {
    }

    /** {@code cloudModels} : identifiants de modèles en ligne. Chaque liste peut manquer. */
    record BenchmarkRequest(Set<@NotBlank String> models, Set<@NotNull UUID> cloudModels) {
        BenchmarkRequest {
            models = models == null ? Set.of() : models;
            cloudModels = cloudModels == null ? Set.of() : cloudModels;
        }
    }

    private final ModelCatalog catalog;
    private final Benchmark benchmark;
    private final CurrentUser currentUser;

    AiController(ModelCatalog catalog, Benchmark benchmark, CurrentUser currentUser) {
        this.catalog = catalog;
        this.benchmark = benchmark;
        this.currentUser = currentUser;
    }

    /** Répond toujours : une IA arrêtée est un état normal, pas une erreur de l'application. */
    @Operation(summary = "État d'Ollama et modèles installés")
    @GetMapping("/status")
    Status status() {
        try {
            List<LocalModel> models = catalog.list();
            return new Status(true, null, catalog.version(),
                    catalog.defaultModel(currentUser.id(), models).orElse(null), models);
        } catch (AiException e) {
            return new Status(false, e.getMessage(), null, null, List.of());
        }
    }

    @Operation(summary = "Choisit le modèle local par défaut")
    @PutMapping("/default-model")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void chooseDefault(@Valid @RequestBody DefaultModelRequest body) {
        catalog.chooseDefault(currentUser.id(), body.model());
    }

    @Operation(summary = "Résultats du comparatif des modèles")
    @GetMapping("/benchmark")
    Benchmark.State benchmark() {
        return benchmark.state(currentUser.id());
    }

    @Operation(summary = "Lance le comparatif des modèles")
    @PostMapping("/benchmark")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void startBenchmark(@Valid @RequestBody BenchmarkRequest body) {
        benchmark.start(currentUser.id(), body.models(), body.cloudModels());
    }

    @Operation(summary = "Arrête le comparatif")
    @PostMapping("/benchmark/stop")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stopBenchmark() {
        benchmark.stop();
    }
}
