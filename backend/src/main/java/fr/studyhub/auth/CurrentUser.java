package fr.studyhub.auth;

import java.util.UUID;

import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

/** Point d'accès unique des autres modules à l'identité du compte connecté. */
@Component
public class CurrentUser {

    public UUID id() {
        return account().getId();
    }

    AccountDetails account() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof AccountDetails account) {
            return account;
        }
        throw new InsufficientAuthenticationException("Connexion requise");
    }
}
