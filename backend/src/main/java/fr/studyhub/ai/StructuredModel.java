package fr.studyhub.ai;

import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/** Demande une réponse complète à un modèle local, avec ou sans structure. Le contenu reste à vérifier par celui qui le demande. */
@Component
public class StructuredModel {

    private static final Logger log = LoggerFactory.getLogger(StructuredModel.class);

    private final ModelGateway gateway;
    private final JsonMapper json;

    StructuredModel(ModelGateway gateway, JsonMapper json) {
        this.gateway = gateway;
        this.json = json;
    }

    /** Texte libre. Vide si la réponse est vide ou coupée, ou si l'arrêt a été demandé. */
    public Optional<String> write(AiRequest request, StopSignal stop) {
        StringBuilder answer = new StringBuilder();
        AiResult result = gateway.generate(request, stop, answer::append);
        if (result.truncated()) {
            log.warn("Réponse trop longue de {} pour {}", request.model(), request.task());
        }
        return result.stopped() || result.truncated() ? Optional.empty()
                : Optional.of(ModelText.clean(answer.toString())).filter(text -> !text.isEmpty());
    }

    /** Vide si la réponse n'est pas du JSON complet, ou si l'arrêt a été demandé. */
    public <T> Optional<T> ask(AiRequest request, StopSignal stop, Class<T> type) {
        if (request.format() == null) {
            throw new IllegalArgumentException("Un schéma est nécessaire");
        }
        StringBuilder answer = new StringBuilder();
        if (gateway.generate(request, stop, answer::append).stopped()) {
            return Optional.empty();
        }
        try {
            return Optional.ofNullable(json.readValue(ModelText.keepLatex(answer.toString()), type));
        } catch (JacksonException e) {
            log.warn("Réponse inutilisable de {} pour {}", request.model(), request.task());
            return Optional.empty();
        }
    }
}
