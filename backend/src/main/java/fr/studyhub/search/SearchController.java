package fr.studyhub.search;

import java.util.List;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.ai.Embedder;
import fr.studyhub.auth.CurrentUser;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Recherche")
@RestController
@RequestMapping("/api/search")
class SearchController {

    /**
     * @param courses  cours dont au moins un document peut servir à répondre
     * @param waiting  documents validés pas encore prêts
     * @param problem  ce qui empêche de les préparer, nul si tout va bien
     * @param failures documents impossibles à préparer
     */
    record Status(List<IndexStore.CourseCount> courses, int waiting, String problem, List<IndexStore.Failure> failures) {
    }

    private final IndexStore store;
    private final IndexWorker worker;
    private final Embedder embedder;
    private final CurrentUser currentUser;

    SearchController(IndexStore store, IndexWorker worker, Embedder embedder, CurrentUser currentUser) {
        this.store = store;
        this.worker = worker;
        this.embedder = embedder;
        this.currentUser = currentUser;
    }

    @Operation(summary = "État de l'index des documents")
    @GetMapping("/status")
    Status status() {
        var owner = currentUser.id();
        int waiting = store.waiting(owner, embedder.model());
        return new Status(store.searchable(owner, embedder.model()), waiting, waiting == 0 ? null : worker.problem(),
                store.failures(owner, embedder.model()));
    }
}
