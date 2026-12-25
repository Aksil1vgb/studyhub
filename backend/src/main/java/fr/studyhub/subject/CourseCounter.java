package fr.studyhub.subject;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/**
 * Nombre de cours par matière. L'interface est déclarée ici et réalisée par le module des cours :
 * les matières n'ont ainsi pas à dépendre des cours.
 */
public interface CourseCounter {

    /** Une matière sans cours est absente du résultat. */
    Map<UUID, Long> countBySubject(Collection<UUID> subjectIds);
}
