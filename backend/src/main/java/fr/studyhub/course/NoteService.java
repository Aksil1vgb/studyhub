package fr.studyhub.course;

import java.util.List;
import java.util.UUID;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.shared.NotFoundException;

import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
class NoteService {

    private final NoteRepository notes;
    private final CourseService courses;
    private final CurrentUser currentUser;

    NoteService(NoteRepository notes, CourseService courses, CurrentUser currentUser) {
        this.notes = notes;
        this.courses = courses;
        this.currentUser = currentUser;
    }

    @Transactional(readOnly = true)
    List<NoteView> list(UUID courseId) {
        courses.get(courseId);
        return notes.findByCourseIdAndOwnerIdOrderByCreatedAt(courseId, currentUser.id())
                .stream().map(NoteService::view).toList();
    }

    @Transactional(readOnly = true)
    List<NoteView> recent() {
        return notes.findTop5ByOwnerIdOrderByUpdatedAtDesc(currentUser.id()).stream().map(NoteService::view).toList();
    }

    NoteView create(UUID courseId) {
        courses.get(courseId);
        return view(notes.save(new Note(currentUser.id(), courseId)));
    }

    NoteView update(UUID id, String title, String content, int version) {
        Note note = find(id);
        if (note.getVersion() != version) {
            throw new ObjectOptimisticLockingFailureException(Note.class, id);
        }
        note.write(title, content);
        // Écrit tout de suite, pour renvoyer le nouveau numéro de version.
        return view(notes.saveAndFlush(note));
    }

    void delete(UUID id) {
        notes.delete(find(id));
    }

    private Note find(UUID id) {
        return notes.findByIdAndOwnerId(id, currentUser.id())
                .orElseThrow(() -> new NotFoundException("Cette note n'existe pas ou a été supprimée."));
    }

    private static NoteView view(Note n) {
        return new NoteView(n.getId(), n.getCourseId(), n.getTitle(), n.getContent(), n.getVersion(), n.getUpdatedAt());
    }
}
