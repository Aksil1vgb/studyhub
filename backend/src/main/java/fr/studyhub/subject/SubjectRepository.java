package fr.studyhub.subject;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface SubjectRepository extends JpaRepository<Subject, UUID> {

    List<Subject> findByOwnerIdAndArchivedAtIsNullOrderByPosition(UUID ownerId);

    List<Subject> findByOwnerIdAndArchivedAtIsNotNullOrderByArchivedAtDesc(UUID ownerId);

    List<Subject> findByOwnerId(UUID ownerId);

    Optional<Subject> findByIdAndOwnerId(UUID id, UUID ownerId);

    @Query("select coalesce(max(s.position), -1) + 1 from Subject s where s.ownerId = :ownerId and s.archivedAt is null")
    int nextPosition(UUID ownerId);
}
