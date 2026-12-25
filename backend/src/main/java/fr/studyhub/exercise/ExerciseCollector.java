package fr.studyhub.exercise;

import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import fr.studyhub.ai.ModelText;
import fr.studyhub.document.DocumentCatalog;
import fr.studyhub.document.DocumentRole;
import fr.studyhub.document.DocumentView;
import fr.studyhub.ingestion.ItemType;
import fr.studyhub.ingestion.ValidatedText;
import fr.studyhub.resource.CourseMaterial;
import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Récupère les énoncés repérés et validés dans les documents, mot pour mot, sans modèle. */
@Component
class ExerciseCollector {

    /** @param corrections exercices, nouveaux ou non, dont la correction vient d'être retrouvée */
    record Result(int added, int corrections) {
    }

    private final ExerciseStore store;
    private final ValidatedText texts;
    private final DocumentCatalog documents;

    ExerciseCollector(ExerciseStore store, ValidatedText texts, DocumentCatalog documents) {
        this.store = store;
        this.texts = texts;
        this.documents = documents;
    }

    @Transactional
    Result collect(UUID ownerId, UUID courseId, List<UUID> documentIds) {
        List<DocumentView> all = documents.list(courseId);
        Map<UUID, DocumentView> byId = all.stream().collect(Collectors.toMap(DocumentView::id, d -> d));
        List<DocumentView> corrected = all.stream().filter(d -> d.role() == DocumentRole.CORRECTION
                && texts.isValidated(d.id())).toList();
        Map<UUID, ValidatedText.Content> contents = new HashMap<>();
        Map<String, Exercise> known = store.list(ownerId, courseId).stream()
                .collect(Collectors.toMap(ExerciseCollector::key, e -> e, (a, b) -> a));
        int added = 0;
        int corrections = 0;
        for (UUID id : new LinkedHashSet<>(documentIds)) {
            DocumentView document = byId.get(id);
            if (document == null) {
                throw new InvalidRequestException("Un document n'est pas dans ce cours.");
            }
            ValidatedText.Content content = contents.computeIfAbsent(id, texts::of);
            List<ValidatedText.Content> sheets = sheets(document, all, corrected).stream()
                    .map(sheet -> contents.computeIfAbsent(sheet.id(), texts::of)).toList();
            List<ValidatedText.Content> series = sheets.isEmpty() ? corrected.stream()
                    .filter(correction -> CorrectionFinder.sharesSheet(document.title(), correction.title()))
                    .map(sheet -> contents.computeIfAbsent(sheet.id(), texts::of)).toList() : List.of();
            for (ValidatedText.Item item : content.items()) {
                if (item.type() != ItemType.EXERCISE || item.content().isBlank()) {
                    continue;
                }
                Exercise old = known.get(ModelText.plain(item.content()));
                UUID exercise = old == null ? null : old.id();
                if (exercise == null) {
                    Source source = CourseMaterial.source(content, item.content(), item.pageStart(), item.pageEnd());
                    exercise = store.insert(ownerId, courseId, Origin.DOCUMENT, source, item.title(), item.content().strip());
                    old = store.get(ownerId, exercise);
                    known.put(ModelText.plain(item.content()), old);
                    added++;
                }
                Optional<Source> correction = old.correction() != null ? Optional.empty()
                        : CorrectionFinder.number(item.title()).flatMap(number -> correction(content, sheets, series, number, item.pageStart()));
                if (correction.isPresent() && store.correct(ownerId, exercise, correction.get())) {
                    known.put(ModelText.plain(item.content()), store.get(ownerId, exercise));
                    corrections++;
                }
            }
        }
        return new Result(added, corrections);
    }

    private static Optional<Source> correction(ValidatedText.Content document, List<ValidatedText.Content> sheets,
            List<ValidatedText.Content> series, String number, int page) {
        return CorrectionFinder.find(document, number, false).or(() -> sheets.stream()
                .flatMap(sheet -> CorrectionFinder.find(sheet, number, true).stream()).findFirst())
                .or(() -> CorrectionFinder.findInSeries(document, number, page, series));
    }

    /** Corrections de ce document : même titre, ou seule correction d'un cours qui n'a qu'une feuille d'exercices. */
    private static List<DocumentView> sheets(DocumentView document, List<DocumentView> all, List<DocumentView> corrections) {
        List<DocumentView> same = corrections.stream()
                .filter(correction -> CorrectionFinder.sameSheet(document.title(), correction.title())).toList();
        if (!same.isEmpty()) {
            return same;
        }
        long exerciseSheets = all.stream().filter(d -> isSheet(d.role())).count();
        long allCorrections = all.stream().filter(d -> d.role() == DocumentRole.CORRECTION).count();
        return isSheet(document.role()) && exerciseSheets == 1 && allCorrections == 1 ? corrections : List.of();
    }

    private static boolean isSheet(DocumentRole role) {
        return role == DocumentRole.TD || role == DocumentRole.TP || role == DocumentRole.ANNALE;
    }

    /** Énoncé d'origine : le modifier ne le fait pas revenir. */
    private static String key(Exercise exercise) {
        return ModelText.plain(exercise.origin() == Origin.DOCUMENT && exercise.source() != null
                ? exercise.source().excerpt() : exercise.statement());
    }
}
