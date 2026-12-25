package fr.studyhub.ai;

import java.util.List;
import java.util.UUID;

/** Rien n'a été envoyé : au moins un cours présent dans la demande n'est pas autorisé pour ce fournisseur. */
public class CloudNotAllowedException extends RuntimeException {

    /** {@code title} est nul si le cours a été supprimé depuis : il ne peut plus être autorisé. */
    public record Course(UUID id, String title) {
    }

    private final transient CloudModel model;
    private final transient List<Course> courses;

    CloudNotAllowedException(CloudModel model, List<Course> courses) {
        super("Cours non autorisés pour " + model.provider());
        this.model = model;
        this.courses = List.copyOf(courses);
    }

    public CloudModel model() {
        return model;
    }

    public List<Course> courses() {
        return courses;
    }
}
