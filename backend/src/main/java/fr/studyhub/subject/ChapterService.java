package fr.studyhub.subject;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.shared.NotFoundException;
import fr.studyhub.shared.Ordering;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class ChapterService {

    private final ChapterRepository chapters;
    private final SubjectService subjects;
    private final CurrentUser currentUser;

    ChapterService(ChapterRepository chapters, SubjectService subjects, CurrentUser currentUser) {
        this.chapters = chapters;
        this.subjects = subjects;
        this.currentUser = currentUser;
    }

    @Transactional(readOnly = true)
    public List<ChapterView> list(UUID subjectId) {
        subjects.get(subjectId);
        return chapters.findBySubjectIdAndOwnerIdOrderByPosition(subjectId, currentUser.id()).stream().map(ChapterService::view).toList();
    }

    ChapterView create(UUID subjectId, String title) {
        subjects.get(subjectId);
        return view(chapters.save(
                new Chapter(currentUser.id(), subjectId, title, chapters.nextPosition(subjectId))));
    }

    ChapterView rename(UUID id, String title) {
        Chapter chapter = find(id);
        chapter.rename(title);
        return view(chapter);
    }

    /** Les cours du chapitre sont conservés, sans chapitre (règle portée par la clé étrangère). */
    void delete(UUID id) {
        chapters.delete(find(id));
    }

    void reorder(UUID subjectId, List<UUID> ids) {
        subjects.get(subjectId);
        Map<UUID, Chapter> existing = chapters.findBySubjectIdAndOwnerIdOrderByPosition(subjectId, currentUser.id()).stream()
                .collect(Collectors.toMap(Chapter::getId, Function.identity()));
        Ordering.requireSameElements(existing.keySet(), ids);
        for (int i = 0; i < ids.size(); i++) {
            existing.get(ids.get(i)).moveTo(i);
        }
    }

    private Chapter find(UUID id) {
        return chapters.findByIdAndOwnerId(id, currentUser.id())
                .orElseThrow(() -> new NotFoundException("Ce chapitre n'existe pas ou a été supprimé."));
    }

    private static ChapterView view(Chapter c) {
        return new ChapterView(c.getId(), c.getSubjectId(), c.getTitle());
    }
}
