package fr.studyhub.course;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface CourseRepository extends JpaRepository<Course, UUID> {

    interface SubjectCount {

        UUID getSubjectId();

        long getTotal();
    }

    List<Course> findBySubjectIdAndOwnerIdOrderByPosition(UUID subjectId, UUID ownerId);

    Optional<Course> findByIdAndOwnerId(UUID id, UUID ownerId);

    List<Course> findByOwnerIdAndSubjectIdInOrderByTitle(UUID ownerId, Collection<UUID> subjectIds);

    @Query("select c.subjectId as subjectId, count(c) as total from Course c where c.subjectId in :ids group by c.subjectId")
    List<SubjectCount> countBySubject(Collection<UUID> ids);

    @Query("select coalesce(max(c.position), -1) + 1 from Course c where c.subjectId = :subjectId")
    int nextPosition(UUID subjectId);
}
