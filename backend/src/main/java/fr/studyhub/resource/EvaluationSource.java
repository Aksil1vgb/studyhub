package fr.studyhub.resource;

import java.util.List;
import java.util.UUID;

/** Module qui évalue des réponses. Le suivi de progression les réunit, sans connaître ces modules. */
public interface EvaluationSource {

    /**
     * Toutes les réponses évaluées dont le cours existe encore, dans un ordre quelconque.
     *
     * @param courseId un seul cours, ou nul pour tous
     */
    List<Evaluation> evaluations(UUID ownerId, UUID courseId);
}
