package fr.studyhub.ai;

import java.time.Duration;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("studyhub.ai")
record AiProperties(@NotBlank String preferredModel, @Min(2048) int contextTokens, @Min(1) int maxOutputTokens,
        @Min(1) int maxOutputTokensStructured, @Min(1) int maxOutputTokensThinking, @NotNull Duration timeout, @NotBlank String embeddingModel,
        @Min(512) int embeddingContextTokens, @NotNull @Valid Cloud cloud) {

    /** Limites d'un envoi en ligne. Les fournisseurs et leurs modèles s'ajoutent dans l'application. */
    record Cloud(@NotBlank String keySecret, @Min(2048) int maxPromptTokens, @Min(256) int maxOutputTokens,
            @NotNull Duration timeout) {

        /** Un record affiche tous ses champs : le secret finirait dans un journal. */
        @Override
        public String toString() {
            return "Cloud[maxPromptTokens=" + maxPromptTokens + ", maxOutputTokens=" + maxOutputTokens + "]";
        }
    }

    int outputTokens(boolean thinking, boolean structured) {
        return thinking ? maxOutputTokensThinking : structured ? maxOutputTokensStructured : maxOutputTokens;
    }
}
