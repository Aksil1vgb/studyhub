package fr.studyhub.search;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * @param automatic     indexe les documents validés en arrière-plan
 * @param minSimilarity ressemblance minimale entre une question et un passage
 */
@Validated
@ConfigurationProperties("studyhub.search")
record SearchProperties(boolean automatic, @DecimalMin("0") @DecimalMax("1") double minSimilarity) {
}
