package fr.studyhub.course;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

interface NoteRepository extends JpaRepository<Note, UUID> {

    List<Note> findByCourseIdAndOwnerIdOrderByCreatedAt(UUID courseId, UUID ownerId);

    List<Note> findTop5ByOwnerIdOrderByUpdatedAtDesc(UUID ownerId);

    Optional<Note> findByIdAndOwnerId(UUID id, UUID ownerId);
}
