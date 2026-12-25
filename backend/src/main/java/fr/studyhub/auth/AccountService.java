package fr.studyhub.auth;

import java.nio.charset.StandardCharsets;

import fr.studyhub.shared.InvalidRequestException;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class AccountService implements UserDetailsService {

    private final AppUserRepository users;
    private final PasswordEncoder passwordEncoder;

    AccountService(AppUserRepository users, PasswordEncoder passwordEncoder) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
    }

    boolean isInitialized() {
        return users.count() > 0;
    }

    /** Crée le compte unique. Synchronisé pour que deux premiers démarrages simultanés n'en créent pas deux. */
    synchronized void createFirstAccount(String username, String password) {
        if (isInitialized()) {
            throw new InvalidRequestException("Un compte existe déjà. Connecte-toi.");
        }
        try {
            users.saveAndFlush(new AppUser(username.strip(), encode(password)));
        } catch (DataIntegrityViolationException e) {
            throw new InvalidRequestException("Un compte existe déjà. Connecte-toi.");
        }
    }

    @Transactional
    void changePassword(String username, String currentPassword, String newPassword) {
        AppUser user = find(username);
        if (!passwordEncoder.matches(currentPassword, user.getPasswordHash())) {
            throw new InvalidRequestException("Le mot de passe actuel est incorrect.");
        }
        user.changePassword(encode(newPassword));
    }

    @Override
    public UserDetails loadUserByUsername(String username) {
        return new AccountDetails(find(username));
    }

    private String encode(String password) {
        // Limite de bcrypt, atteinte avant 64 caractères si le mot de passe contient beaucoup d'accents.
        if (password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new InvalidRequestException("Ce mot de passe est trop long. Raccourcis-le.");
        }
        return passwordEncoder.encode(password);
    }

    private AppUser find(String username) {
        return users.findByUsernameIgnoreCase(username.strip())
                .orElseThrow(() -> new UsernameNotFoundException("Compte inconnu"));
    }
}
