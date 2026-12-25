package fr.studyhub.shared;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** En-tête de la description de l'API, lisible sur {@code /api/docs}. */
@Configuration
class ApiDescription {

    @Bean
    OpenAPI openApi() {
        return new OpenAPI().info(new Info().title("API de StudyHub").description("""
                Toutes les adresses demandent une session, sauf l'état du compte, sa création et la connexion.
                Une écriture demande aussi le jeton CSRF : la valeur du cookie XSRF-TOKEN, dans l'en-tête X-XSRF-TOKEN.
                Une erreur suit la RFC 9457 : « code » est stable, « detail » s'affiche tel quel, « errors » donne les champs à corriger."""));
    }
}
