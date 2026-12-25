package fr.studyhub.subject;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface ChapterRepository extends JpaRepository<Chapter, UUID> {

    List<Chapter> findBySubjectIdAndOwnerIdOrderByPosition(UUID subjectId, UUID ownerId);

    Optional<Chapter> findByIdAndOwnerId(UUID id, UUID ownerId);

    @Query("select coalesce(max(c.position), -1) + 1 from Chapter c where c.subjectId = :subjectId")
    int nextPosition(UUID subjectId);
}
