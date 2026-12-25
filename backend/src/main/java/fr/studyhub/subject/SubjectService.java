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
public class SubjectService {

    private final SubjectRepository subjects;
    private final CourseCounter courseCounter;
    private final CurrentUser currentUser;

    SubjectService(SubjectRepository subjects, CourseCounter courseCounter, CurrentUser currentUser) {
        this.subjects = subjects;
        this.courseCounter = courseCounter;
        this.currentUser = currentUser;
    }

    /** Matières du compte connecté, archivées comprises, indexées par identifiant. */
    @Transactional(readOnly = true)
    public Map<UUID, SubjectView> allById() {
        return views(subjects.findByOwnerId(currentUser.id())).stream()
                .collect(Collectors.toMap(SubjectView::id, Function.identity()));
    }

    /** Matière du compte connecté. Échoue si elle n'existe pas ou appartient à un autre compte. */
    @Transactional(readOnly = true)
    public SubjectView get(UUID id) {
        return views(List.of(find(id))).getFirst();
    }

    @Transactional(readOnly = true)
    List<SubjectView> list(boolean archived) {
        UUID owner = currentUser.id();
        return views(archived
                ? subjects.findByOwnerIdAndArchivedAtIsNotNullOrderByArchivedAtDesc(owner)
                : subjects.findByOwnerIdAndArchivedAtIsNullOrderByPosition(owner));
    }

    SubjectView create(String name, String description, String color, String icon) {
        UUID owner = currentUser.id();
        Subject subject = new Subject(owner, subjects.nextPosition(owner));
        subject.describe(name, description, color, icon);
        return view(subjects.save(subject), 0);
    }

    SubjectView update(UUID id, String name, String description, String color, String icon) {
        Subject subject = find(id);
        subject.describe(name, description, color, icon);
        return views(List.of(subject)).getFirst();
    }

    void archive(UUID id) {
        find(id).archive();
    }

    /** La matière restaurée reprend place en fin de liste. */
    void restore(UUID id) {
        Subject subject = find(id);
        if (subject.getArchivedAt() != null) {
            subject.restore(subjects.nextPosition(currentUser.id()));
        }
    }

    /** Supprime aussi les chapitres et les cours, par cascade en base. */
    void delete(UUID id) {
        subjects.delete(find(id));
    }

    void reorder(List<UUID> ids) {
        Map<UUID, Subject> active = subjects.findByOwnerIdAndArchivedAtIsNullOrderByPosition(currentUser.id())
                .stream().collect(Collectors.toMap(Subject::getId, Function.identity()));
        Ordering.requireSameElements(active.keySet(), ids);
        for (int i = 0; i < ids.size(); i++) {
            active.get(ids.get(i)).moveTo(i);
        }
    }

    private Subject find(UUID id) {
        return subjects.findByIdAndOwnerId(id, currentUser.id())
                .orElseThrow(() -> new NotFoundException("Cette matière n'existe pas ou a été supprimée."));
    }

    private List<SubjectView> views(List<Subject> list) {
        Map<UUID, Long> counts = courseCounter.countBySubject(list.stream().map(Subject::getId).toList());
        return list.stream().map(s -> view(s, counts.getOrDefault(s.getId(), 0L))).toList();
    }

    private static SubjectView view(Subject s, long courseCount) {
        return new SubjectView(s.getId(), s.getName(), s.getDescription(), s.getColor(), s.getIcon(),
                s.getArchivedAt() != null, courseCount);
    }
}
