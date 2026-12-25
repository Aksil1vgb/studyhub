package fr.studyhub.document;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface DocumentRepository extends JpaRepository<Document, UUID> {

    List<Document> findByCourseIdAndOwnerIdOrderByCreatedAt(UUID courseId, UUID ownerId);

    Optional<Document> findByIdAndOwnerId(UUID id, UUID ownerId);

    /** Titres des documents du cours qui ont exactement ce contenu. */
    @Query("""
            select d.title from Document d, DocumentVersion v
            where v.documentId = d.id and d.courseId = :courseId and d.ownerId = :ownerId and v.sha256 = :sha256
            """)
    List<String> titlesWithContent(UUID courseId, UUID ownerId, String sha256);

    /** Titres des cours qui contiennent déjà ce fichier. */
    @Query("""
            select distinct c.title from Document d, DocumentVersion v, Course c
            where v.documentId = d.id and c.id = d.courseId and d.ownerId = :ownerId and v.sha256 = :sha256
            """)
    List<String> coursesWithContent(UUID ownerId, String sha256);

    interface CourseCount {
        UUID getCourseId();

        long getDocuments();
    }

    @Query("""
            select d.courseId as courseId, count(d) as documents from Document d
            where d.ownerId = :ownerId group by d.courseId
            """)
    List<CourseCount> countByCourse(UUID ownerId);
}
