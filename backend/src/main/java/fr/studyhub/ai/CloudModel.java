package fr.studyhub.ai;

import java.math.BigDecimal;
import java.util.UUID;

/** Modèle en ligne ajouté par la personne. Prix en dollars par million de jetons. */
public record CloudModel(UUID id, UUID providerId, String provider, String name, BigDecimal inputPrice,
        BigDecimal outputPrice) {

    private static final BigDecimal MILLION = BigDecimal.valueOf(1_000_000);

    BigDecimal cost(long promptTokens, long outputTokens) {
        return inputPrice.multiply(BigDecimal.valueOf(promptTokens))
                .add(outputPrice.multiply(BigDecimal.valueOf(outputTokens))).divide(MILLION);
    }
}
