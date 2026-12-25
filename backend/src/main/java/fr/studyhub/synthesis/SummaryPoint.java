package fr.studyhub.synthesis;

import java.util.UUID;

import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Source;

/** {@code source} est nulle pour un point écrit à la main. {@code edited} : modifié à la main depuis sa création. */
record SummaryPoint(UUID id, SummarySection section, String content, Origin origin, boolean edited, Source source) {
}
