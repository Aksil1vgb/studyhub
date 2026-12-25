package fr.studyhub.document;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

interface DocumentVersionRepository extends JpaRepository<DocumentVersion, UUID> {

    /** De la plus ancienne à la plus récente. */
    List<DocumentVersion> findByOwnerIdAndDocumentIdInOrderByNumber(UUID ownerId, Collection<UUID> documentIds);
}
