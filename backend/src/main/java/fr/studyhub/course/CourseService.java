package fr.studyhub.course;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.shared.InvalidRequestException;
import fr.studyhub.shared.NotFoundException;
import fr.studyhub.shared.Ordering;
import fr.studyhub.subject.ChapterService;
import fr.studyhub.subject.ChapterView;
import fr.studyhub.subject.SubjectService;
import fr.studyhub.subject.SubjectView;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class CourseService {

    record Outline(SubjectView subject, List<ChapterView> chapters, List<CourseView> courses) {
    }

    /** Cours d'un chapitre, dans l'ordre voulu. {@code chapterId} nul : cours sans chapitre. */
    record Group(UUID chapterId, List<UUID> courseIds) {
    }

    private final CourseRepository courses;
    private final SubjectService subjects;
    private final ChapterService chapters;
    private final CurrentUser currentUser;

    CourseService(CourseRepository courses, SubjectService subjects, ChapterService chapters,
            CurrentUser currentUser) {
        this.courses = courses;
        this.subjects = subjects;
        this.chapters = chapters;
        this.currentUser = currentUser;
    }

    /** Cours du compte connecté. Échoue s'il n'existe pas ou appartient à un autre compte. */
    @Transactional(readOnly = true)
    public CourseView get(UUID id) {
        return view(find(id));
    }

    /** Tous les cours des matières non archivées. */
    @Transactional(readOnly = true)
    public List<CourseView> listActive() {
        Collection<UUID> active = subjects.allById().values().stream()
                .filter(s -> !s.archived()).map(SubjectView::id).toList();
        return courses.findByOwnerIdAndSubjectIdInOrderByTitle(currentUser.id(), active).stream()
                .map(CourseService::view).toList();
    }

    /** Cours d'une matière, dans l'ordre choisi. */
    @Transactional(readOnly = true)
    public List<CourseView> ofSubject(UUID subjectId) {
        return courses.findBySubjectIdAndOwnerIdOrderByPosition(subjectId, currentUser.id()).stream()
                .map(CourseService::view).toList();
    }

    @Transactional(readOnly = true)
    Outline outline(UUID subjectId) {
        return new Outline(subjects.get(subjectId), chapters.list(subjectId), ofSubject(subjectId));
    }

    CourseView create(UUID subjectId, UUID chapterId, String title, String description) {
        requireChapterOf(subjectId, chapterId);
        Course course = new Course(currentUser.id(), subjectId);
        course.describe(title, description);
        course.place(chapterId, courses.nextPosition(subjectId));
        return view(courses.save(course));
    }

    CourseView update(UUID id, UUID chapterId, String title, String description) {
        Course course = find(id);
        course.describe(title, description);
        if (!Objects.equals(course.getChapterId(), chapterId)) {
            requireChapterOf(course.getSubjectId(), chapterId);
            course.place(chapterId, courses.nextPosition(course.getSubjectId()));
        }
        return view(course);
    }

    void delete(UUID id) {
        courses.delete(find(id));
    }

    /** Réorganise d'un coup tous les cours d'une matière, y compris d'un chapitre à l'autre. */
    void arrange(UUID subjectId, List<Group> groups) {
        Set<UUID> chapterIds = chapterIds(subjectId);
        Map<UUID, Course> existing = courses.findBySubjectIdAndOwnerIdOrderByPosition(subjectId, currentUser.id()).stream()
                .collect(Collectors.toMap(Course::getId, Function.identity()));
        Ordering.requireSameElements(existing.keySet(),
                groups.stream().flatMap(group -> group.courseIds().stream()).toList());
        int position = 0;
        for (Group group : groups) {
            if (group.chapterId() != null && !chapterIds.contains(group.chapterId())) {
                throw unknownChapter();
            }
            for (UUID courseId : group.courseIds()) {
                existing.get(courseId).place(group.chapterId(), position++);
            }
        }
    }

    private void requireChapterOf(UUID subjectId, UUID chapterId) {
        Set<UUID> chapterIds = chapterIds(subjectId);
        if (chapterId != null && !chapterIds.contains(chapterId)) {
            throw unknownChapter();
        }
    }

    /** Vérifie au passage que la matière appartient au compte connecté. */
    private Set<UUID> chapterIds(UUID subjectId) {
        return chapters.list(subjectId).stream().map(ChapterView::id).collect(Collectors.toSet());
    }

    private static InvalidRequestException unknownChapter() {
        return new InvalidRequestException("Ce chapitre n'appartient pas à la matière.");
    }

    private Course find(UUID id) {
        return courses.findByIdAndOwnerId(id, currentUser.id())
                .orElseThrow(() -> new NotFoundException("Ce cours n'existe pas ou a été supprimé."));
    }

    private static CourseView view(Course c) {
        return new CourseView(c.getId(), c.getSubjectId(), c.getChapterId(), c.getTitle(), c.getDescription());
    }
}
