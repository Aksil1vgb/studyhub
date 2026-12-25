package fr.studyhub.auth;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.shared.InvalidRequestException;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Compte")
@RestController
@RequestMapping("/api/auth")
class AuthController {

    // bcrypt ignore ce qui dépasse 72 octets : on borne donc la longueur.
    record SetupRequest(
            @NotBlank(message = "Indique un nom d'utilisateur.")
            @Size(max = 50, message = "50 caractères au maximum.") String username,
            @NotBlank(message = "Choisis un mot de passe.")
            @Size(min = 8, max = 64, message = "Entre 8 et 64 caractères.") String password) {
    }

    record LoginRequest(
            @NotBlank(message = "Indique ton nom d'utilisateur.") String username,
            @NotBlank(message = "Indique ton mot de passe.") String password) {
    }

    record PasswordRequest(
            @NotBlank(message = "Indique ton mot de passe actuel.") String currentPassword,
            @NotBlank(message = "Choisis un mot de passe.")
            @Size(min = 8, max = 64, message = "Entre 8 et 64 caractères.") String newPassword) {
    }

    /** {@code username} est nul si personne n'est connecté. */
    record Status(boolean initialized, String username) {
    }

    private final AccountService accounts;
    private final AuthenticationManager authenticationManager;
    private final SecurityContextRepository contextRepository;
    private final LoginAttempts attempts;
    private final CurrentUser currentUser;

    AuthController(AccountService accounts, AuthenticationManager authenticationManager,
            SecurityContextRepository contextRepository, LoginAttempts attempts, CurrentUser currentUser) {
        this.accounts = accounts;
        this.authenticationManager = authenticationManager;
        this.contextRepository = contextRepository;
        this.attempts = attempts;
        this.currentUser = currentUser;
    }

    @Operation(summary = "Dit si le compte existe et qui est connecté")
    @GetMapping("/status")
    Status status(@AuthenticationPrincipal AccountDetails account) {
        return new Status(account != null || accounts.isInitialized(), account == null ? null : account.getUsername());
    }

    @Operation(summary = "Crée le compte, une seule fois")
    @PostMapping("/setup")
    @ResponseStatus(HttpStatus.CREATED)
    Status setup(@Valid @RequestBody SetupRequest body, HttpServletRequest request, HttpServletResponse response) {
        accounts.createFirstAccount(body.username(), body.password());
        return signIn(body.username(), body.password(), request, response);
    }

    @Operation(summary = "Ouvre une session")
    @PostMapping("/login")
    ResponseEntity<Object> login(@Valid @RequestBody LoginRequest body, HttpServletRequest request,
            HttpServletResponse response) {
        attempts.requireAllowed();
        try {
            Status status = signIn(body.username(), body.password(), request, response);
            attempts.succeeded();
            return ResponseEntity.ok(status);
        } catch (AuthenticationException e) {
            attempts.failed();
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(ProblemDetail.forStatusAndDetail(
                    HttpStatus.UNAUTHORIZED, "Nom d’utilisateur ou mot de passe incorrect."));
        }
    }

    @Operation(summary = "Change le mot de passe")
    @PutMapping("/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changePassword(@Valid @RequestBody PasswordRequest body) {
        attempts.requireAllowed();
        try {
            accounts.changePassword(currentUser.account().getUsername(), body.currentPassword(), body.newPassword());
            attempts.succeeded();
        } catch (InvalidRequestException e) {
            attempts.failed();
            throw e;
        }
    }

    private Status signIn(String username, String password, HttpServletRequest request, HttpServletResponse response) {
        Authentication authentication = authenticationManager
                .authenticate(UsernamePasswordAuthenticationToken.unauthenticated(username, password));
        // Nouvel identifiant de session à la connexion, contre la fixation de session.
        request.getSession(true);
        request.changeSessionId();
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.setContext(context);
        contextRepository.saveContext(context, request, response);
        return new Status(true, authentication.getName());
    }
}
