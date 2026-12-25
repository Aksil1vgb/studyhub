# Tranche verticale de référence : les matières

Ce code est compilé et testé par `tools/verify-skills`. Pars de lui pour une nouvelle ressource. Les numéros de migration sont ceux de l'exemple : dans le projet, prends le prochain numéro libre.

Sommaire : migration, module, API, erreurs, sécurité, configuration.

## Migration

```sql
-- fichier: backend/src/main/resources/db/migration/V1__create_account_and_organisation.sql
CREATE TABLE app_user (
    id            uuid PRIMARY KEY,
    email         text NOT NULL,
    password_hash text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX app_user_email_uq ON app_user (lower(email));

CREATE TABLE subject (
    id         uuid PRIMARY KEY,
    owner_id   uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    name       varchar(120) NOT NULL,
    created_at timestamptz NOT NULL,
    version    bigint NOT NULL,
    UNIQUE (id, owner_id)
);
CREATE INDEX subject_owner_idx ON subject (owner_id, created_at DESC);

CREATE TABLE chapter (
    id         uuid PRIMARY KEY,
    owner_id   uuid NOT NULL,
    subject_id uuid NOT NULL,
    title      varchar(200) NOT NULL,
    position   int NOT NULL,
    FOREIGN KEY (subject_id, owner_id) REFERENCES subject (id, owner_id) ON DELETE CASCADE,
    UNIQUE (id, subject_id)
);
CREATE INDEX chapter_subject_idx ON chapter (subject_id, position);

CREATE TABLE course (
    id         uuid PRIMARY KEY,
    owner_id   uuid NOT NULL,
    subject_id uuid NOT NULL,
    chapter_id uuid,
    title      varchar(200) NOT NULL,
    position   int NOT NULL DEFAULT 0,
    FOREIGN KEY (subject_id, owner_id) REFERENCES subject (id, owner_id) ON DELETE CASCADE,
    FOREIGN KEY (chapter_id, subject_id) REFERENCES chapter (id, subject_id) ON DELETE SET NULL (chapter_id),
    UNIQUE (id, owner_id)
);
CREATE INDEX course_subject_idx ON course (subject_id, position);
CREATE INDEX course_chapter_idx ON course (chapter_id);
```

- Les clés étrangères composées empêchent la base elle-même de ranger un cours dans la matière d'un autre, ou dans le chapitre d'une autre matière.
- Supprimer un chapitre laisse ses cours dans la matière : `SET NULL (chapter_id)` ne touche que cette colonne.
- PostgreSQL n'indexe pas les clés étrangères tout seul, d'où les index.
- `name` est une donnée saisie par l'utilisateur. Aucune migration n'insère de matière ou de cours.

L'extrait garde le minimum. Couleur, icône, description, ordre et archivage suivent le même modèle.

## Module

```java
// fichier: backend/src/main/java/fr/studyhub/StudyHubApplication.java
package fr.studyhub;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class StudyHubApplication {
    public static void main(String[] args) {
        SpringApplication.run(StudyHubApplication.class, args);
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/subject/Subject.java
package fr.studyhub.subject;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Version;

@Entity
class Subject {

    @Id
    private UUID id;
    @Column(nullable = false, updatable = false)
    private UUID ownerId;
    @Column(nullable = false, length = 120)
    private String name;
    @Column(nullable = false, updatable = false)
    private Instant createdAt;
    @Version
    private Long version;

    protected Subject() {
    }

    Subject(UUID ownerId, String name) {
        this.id = UUID.randomUUID();
        this.ownerId = ownerId;
        this.name = name;
        this.createdAt = Instant.now();
    }

    UUID id() { return id; }
    String name() { return name; }
    Instant createdAt() { return createdAt; }
}
```

`version` est un `Long` nul avant l'insertion : c'est ce qui permet à Spring Data de voir que l'entité est nouvelle malgré son `id` déjà rempli.

```java
// fichier: backend/src/main/java/fr/studyhub/subject/SubjectRepository.java
package fr.studyhub.subject;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.repository.Repository;

// Repository et non JpaRepository : findById sans propriétaire n'existe pas ici
interface SubjectRepository extends Repository<Subject, UUID> {

    Subject save(Subject subject);

    Optional<Subject> findByIdAndOwnerId(UUID id, UUID ownerId);

    Slice<Subject> findByOwnerIdOrderByCreatedAtDesc(UUID ownerId, Pageable pageable);
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/subject/SubjectService.java
package fr.studyhub.subject;

import java.util.List;
import java.util.UUID;

import fr.studyhub.shared.NotFoundException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class SubjectService {

    private static final int MAX_PAGE_SIZE = 100;
    private final SubjectRepository repository;

    SubjectService(SubjectRepository repository) {
        this.repository = repository;
    }

    @Transactional
    public SubjectView create(UUID ownerId, String name) {
        return SubjectView.of(repository.save(new Subject(ownerId, name.strip())));
    }

    public SubjectView get(UUID ownerId, UUID subjectId) {
        return repository.findByIdAndOwnerId(subjectId, ownerId)
                .map(SubjectView::of)
                .orElseThrow(() -> new NotFoundException("subject", subjectId));
    }

    public List<SubjectView> list(UUID ownerId, int page, int size) {
        var pageable = PageRequest.of(page, Math.min(size, MAX_PAGE_SIZE));
        return repository.findByOwnerIdOrderByCreatedAtDesc(ownerId, pageable)
                .map(SubjectView::of)
                .getContent();
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/subject/SubjectView.java
package fr.studyhub.subject;

import java.time.Instant;
import java.util.UUID;

public record SubjectView(UUID id, String name, Instant createdAt) {
    static SubjectView of(Subject subject) {
        return new SubjectView(subject.id(), subject.name(), subject.createdAt());
    }
}
```

## API

```java
// fichier: backend/src/main/java/fr/studyhub/subject/SubjectController.java
package fr.studyhub.subject;

import java.net.URI;
import java.util.List;
import java.util.UUID;

import fr.studyhub.auth.StudyHubUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/subjects")
class SubjectController {

    record CreateSubject(@NotBlank @Size(max = 120) String name) {}

    private final SubjectService service;

    SubjectController(SubjectService service) {
        this.service = service;
    }

    @PostMapping
    ResponseEntity<SubjectView> create(@AuthenticationPrincipal StudyHubUser user,
                                      @Valid @RequestBody CreateSubject request) {
        var subject = service.create(user.id(), request.name());
        return ResponseEntity.created(URI.create("/api/subjects/" + subject.id())).body(subject);
    }

    @GetMapping("/{id}")
    SubjectView get(@AuthenticationPrincipal StudyHubUser user, @PathVariable UUID id) {
        return service.get(user.id(), id);
    }

    @GetMapping
    List<SubjectView> list(@AuthenticationPrincipal StudyHubUser user,
                          @RequestParam(defaultValue = "0") @Min(0) int page,
                          @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        return service.list(user.id(), page, size);
    }
}
```

L'identité vient toujours de `@AuthenticationPrincipal`. Un `ownerId` reçu dans le corps ou l'URL serait choisi par l'attaquant.

## Erreurs

```java
// fichier: backend/src/main/java/fr/studyhub/shared/NotFoundException.java
package fr.studyhub.shared;

public class NotFoundException extends RuntimeException {
    public NotFoundException(String resource, Object id) {
        super(resource + " introuvable : " + id);
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/shared/ApiExceptionHandler.java
package fr.studyhub.shared;

import java.util.LinkedHashMap;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

@RestControllerAdvice
class ApiExceptionHandler extends ResponseEntityExceptionHandler {

    @ExceptionHandler(NotFoundException.class)
    ProblemDetail notFound(NotFoundException exception) {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "Ressource introuvable");
        problem.setProperty("code", "NOT_FOUND");
        return problem;
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException exception,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        var fields = new LinkedHashMap<String, String>();
        exception.getBindingResult().getFieldErrors()
                .forEach(error -> fields.putIfAbsent(error.getField(), error.getDefaultMessage()));
        var problem = ProblemDetail.forStatusAndDetail(status, "Requête invalide");
        problem.setProperty("code", "VALIDATION_FAILED");
        problem.setProperty("fields", fields);
        return handleExceptionInternal(exception, problem, headers, status, request);
    }
}
```

## Sécurité

```java
// fichier: backend/src/main/java/fr/studyhub/auth/StudyHubUser.java
package fr.studyhub.auth;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

public record StudyHubUser(UUID id, String email, String passwordHash) implements UserDetails {

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        return List.of(new SimpleGrantedAuthority("ROLE_USER"));
    }

    @Override
    public String getPassword() { return passwordHash; }

    @Override
    public String getUsername() { return email; }

    // Un record affiche tous ses champs : sans ceci, le hash finirait dans les logs
    @Override
    public String toString() { return "StudyHubUser[" + id + "]"; }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/auth/SecurityConfig.java
package fr.studyhub.auth;

import java.util.UUID;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;

@Configuration
class SecurityConfig {

    @Bean
    SecurityFilterChain api(HttpSecurity http) throws Exception {
        return http
                .authorizeHttpRequests(requests -> requests
                        // La requête initiale a déjà été autorisée ; ceci couvre la fin des SSE et /error
                        .dispatcherTypeMatchers(DispatcherType.ASYNC, DispatcherType.ERROR).permitAll()
                        .requestMatchers("/api/auth/login", "/actuator/health").permitAll()
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().denyAll())
                .csrf(csrf -> csrf.spa())
                .formLogin(form -> form
                        .loginProcessingUrl("/api/auth/login")
                        .successHandler((request, response, authentication) ->
                                response.setStatus(HttpServletResponse.SC_NO_CONTENT))
                        .failureHandler((request, response, exception) ->
                                response.setStatus(HttpServletResponse.SC_UNAUTHORIZED)))
                .logout(logout -> logout
                        .logoutUrl("/api/auth/logout")
                        .logoutSuccessHandler((request, response, authentication) ->
                                response.setStatus(HttpServletResponse.SC_NO_CONTENT)))
                .exceptionHandling(errors -> errors
                        .authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .build();
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    @Bean
    UserDetailsService users(JdbcClient jdbc) {
        return email -> jdbc.sql("SELECT id, email, password_hash FROM app_user WHERE lower(email) = lower(:email)")
                .param("email", email)
                .query((row, index) -> new StudyHubUser(row.getObject("id", UUID.class),
                        row.getString("email"), row.getString("password_hash")))
                .optional()
                .orElseThrow(() -> new UsernameNotFoundException("Identifiants invalides"));
    }
}
```

`csrf.spa()` pose le cookie `XSRF-TOKEN`, que le front renvoie dans l'en-tête `X-XSRF-TOKEN`. Le jeton change à la connexion et à la déconnexion : le front relit le cookie à chaque requête au lieu de le mémoriser.

Une limitation des tentatives de connexion par compte et par IP est à ajouter avant toute mise en ligne publique.

## Configuration

```yaml
# fichier: backend/src/main/resources/application.yaml
spring:
  application:
    name: studyhub
  threads:
    virtual:
      enabled: true
  datasource:
    url: ${STUDYHUB_DB_URL:jdbc:postgresql://localhost:5432/studyhub}
    username: ${STUDYHUB_DB_USER:studyhub}
    password: ${STUDYHUB_DB_PASSWORD:}
  jpa:
    open-in-view: false
    hibernate:
      ddl-auto: validate
  ai:
    retry:
      max-attempts: 1
    ollama:
      base-url: ${OLLAMA_BASE_URL:http://localhost:11434}
      init:
        pull-model-strategy: never
      embedding:
        model: qwen3-embedding:0.6b
        num-gpu: 0
server:
  servlet:
    session:
      cookie:
        http-only: true
        same-site: lax
        secure: ${STUDYHUB_COOKIE_SECURE:true}
studyhub:
  ai:
    local-concurrency: 1
    local-timeout: 5m
    cloud:
      enabled: ${STUDYHUB_CLOUD_ENABLED:false}
      base-url: ${STUDYHUB_CLOUD_BASE_URL:}
      api-key: ${STUDYHUB_CLOUD_API_KEY:}
      timeout: 2m
    tasks:
      EXPLAIN: { prefer-cloud: false, local: { model: "qwen3:8b", context-tokens: 8192, max-output-tokens: 1500, temperature: 0.3 } }
      ANSWER_WITH_SOURCES: { prefer-cloud: false, local: { model: "qwen3:8b", context-tokens: 8192, max-output-tokens: 1200, temperature: 0.2 } }
      GENERATE_CONTENT: { prefer-cloud: false, local: { model: "qwen3:8b", context-tokens: 8192, max-output-tokens: 2500, temperature: 0.3 } }
      DEEP_REASONING: { prefer-cloud: true, local: { model: "qwen3:8b", thinking: true, context-tokens: 8192, max-output-tokens: 4000, temperature: 0.6 } }
```

`open-in-view: false` évite les requêtes SQL déclenchées pendant la sérialisation JSON.
