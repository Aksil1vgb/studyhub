package fr.studyhub.ingestion;

import java.time.Duration;

import jakarta.validation.constraints.NotNull;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * @param automatic       analyse les documents dès leur import
 * @param conversionLimit durée maximale pour convertir un document en PDF
 * @param pageLimit       durée maximale pour lire une page scannée
 */
@Validated
@ConfigurationProperties("studyhub.analysis")
record AnalysisProperties(boolean automatic, @NotNull Duration conversionLimit, @NotNull Duration pageLimit) {
}
