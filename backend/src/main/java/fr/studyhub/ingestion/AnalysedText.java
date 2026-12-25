package fr.studyhub.ingestion;

import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Service;

/** Texte et plan d'un document, tels que corrigés à la relecture. Lisible hors de toute requête. */
@Service
public class AnalysedText {

    private final AnalysisStore store;

    AnalysedText(AnalysisStore store) {
        this.store = store;
    }

    public List<PageView> pages(UUID versionId) {
        return store.pages(versionId);
    }

    public List<Section> sections(UUID versionId) {
        return store.sections(versionId);
    }
}
