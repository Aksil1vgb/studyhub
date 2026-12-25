---
name: springboot-architect
description: Architecture backend de StudyHub en Java 21, Spring Boot 4, PostgreSQL, Flyway et Spring Security. À utiliser dès qu'on touche au dossier backend/ - créer ou modifier un endpoint REST, une entité JPA, une migration SQL, un module, l'authentification, une transaction, une tâche asynchrone ou un flux SSE - même si la demande dit seulement « ajoute les cours », « corrige cette API » ou « erreur 403 ». Ne couvre ni le choix ou l'appel des modèles IA (local-ai-engineering), ni l'extraction et la recherche documentaire (rag-document-engineering).
---

# Architecture backend StudyHub

Versions de référence : `docs/skills.md`. Lis-le avant d'ajouter une dépendance.

## Frontières

Ce skill décide : modules, HTTP, transactions, schéma SQL, sécurité, travaux asynchrones.
Les autres décident : appel d'un modèle → `local-ai-engineering` ; tables et requêtes vectorielles → `rag-document-engineering` ; contenu pédagogique → `interactive-learning-design` ; forme et niveau des tests → `quality-assurance`.

## Décisions du projet

| Sujet | Décision | Raison |
|---|---|---|
| Structure | Monolithe modulaire, un package par fonctionnalité sous `fr.studyhub` : `auth`, `subject`, `course`, `document`, `ingestion`, `ai`, `rag`, `assistant`, `resource`, `synthesis`, `visual`, `quiz`, `exercise`, `flashcard`, `exam`, `review`, `progress`, `stats`, `backup`, `shared` | Un seul déploiement, mais des frontières vérifiées par Spring Modulith |
| Session | Cookie de session `HttpOnly` et `csrf.spa()`, front servi sur la même origine | Un JWT dans `localStorage` est lisible par toute faille XSS |
| Propriété des données | Chaque table métier porte `owner_id`, et chaque requête filtre dessus | L'application démarre avec un seul compte, mais la mise en ligne ne doit pas refaire la base. Empêche de lire le cours d'un autre en changeant l'identifiant dans l'URL (IDOR) |
| Schéma | Flyway seul écrit le schéma, `ddl-auto: validate` | `update` modifie la base sans trace ni retour possible |
| Erreurs | `ProblemDetail` (RFC 9457) avec une propriété `code` stable | Le front teste `code`, jamais un texte |
| Traitement long | Ligne `ingestion_job` en base et worker, réponse `202` | Une requête HTTP coupée ne perd pas le travail |
| Contenu | Matière → chapitre facultatif → cours → documents. Aucune matière, aucun cours ni aucun type de matière dans le code ou les migrations | L'utilisateur construit son programme, dans n'importe quel domaine |
| Concurrence | Virtual threads activés | La charge est faite d'attentes : base, Ollama, disque |

## Pièges de Spring Boot 4

Beaucoup d'exemples en ligne visent Boot 3. Ici :

- `spring-boot-starter-webmvc` remplace `spring-boot-starter-web`.
- `spring-boot-starter-flyway` est nécessaire, `flyway-core` seul ne déclenche plus rien. Ajoute `flyway-database-postgresql`.
- Jackson 3 : packages `tools.jackson.*` et `JsonMapper`. Seules les annotations restent dans `com.fasterxml.jackson.annotation`.
- `@MockitoBean` remplace `@MockBean`.
- Les annotations de test ont changé de package, par exemple `org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc`.

## Ajouter une fonctionnalité

1. Choisis le module propriétaire. Si deux modules semblent convenir, c'est celui qui possède la table.
2. Écris la migration `V<n>__<verbe>_<objet>.sql`. Ne modifie jamais une migration déjà poussée : Flyway compare les sommes de contrôle.
3. Écris l'entité et le repository en visibilité package : seuls le service et les DTO sont publics. Toute méthode de lecture prend `ownerId`.
4. Écris le service `@Transactional`. Aucun appel réseau dans la transaction : une génération de 40 s garderait une connexion du pool pendant 40 s.
5. Écris le contrôleur : records de requête et de réponse, `@Valid`, jamais d'entité JPA en sortie.
6. Teste selon `quality-assurance`, au minimum le cas nominal, l'entrée invalide et l'accès par un autre utilisateur.

Code complet d'une tranche verticale, sécurité comprise : `references/tranche-verticale.md`.
Travaux asynchrones et SSE : `references/async-et-sse.md`.

## Conventions HTTP

| Cas | Statut |
|---|---|
| Création | `201` et en-tête `Location` |
| Travail accepté | `202` et URL de suivi |
| Entrée invalide | `400`, `code: VALIDATION_FAILED` |
| Non connecté | `401` |
| Ressource absente **ou appartenant à un autre** | `404`, `code: NOT_FOUND` |
| Conflit de version ou doublon | `409` |

Répondre `403` pour la ressource d'un autre confirmerait qu'elle existe, d'où le `404`.

## Bonnes et mauvaises pratiques

**Contrôle de propriété**

```java
// Mauvais : la vérification peut être oubliée, et la donnée est déjà chargée
Subject subject = repository.findById(id).orElseThrow();

// Bon : la requête ne peut pas renvoyer le cours d'un autre
Subject subject = repository.findByIdAndOwnerId(id, ownerId)
        .orElseThrow(() -> new NotFoundException("subject", id));
```

**Transaction et réseau**

```java
// Mauvais : la connexion PostgreSQL reste prise pendant la génération
@Transactional
public Quiz generate(UUID courseId) {
    var course = load(courseId);
    return save(gateway.generate(course));
}

// Bon : lire, appeler hors transaction, puis écrire
public Quiz generate(UUID courseId) {
    var course = reader.load(courseId);       // transaction courte
    var draft = gateway.generate(course);     // aucune connexion détenue
    return writer.save(courseId, draft);      // transaction courte
}
```

`reader` et `writer` sont d'autres beans : un appel `this.save()` contourne le proxy, donc `@Transactional` y serait ignoré.

**Frontière de module**

```java
// Mauvais : rag dépend d'un détail interne de document
import fr.studyhub.document.internal.DocumentEntity;

// Bon : rag utilise ce que document publie à la racine de son package
import fr.studyhub.document.DocumentCatalog;
```

## Critères vérifiables

- [ ] `./mvnw verify` passe, test de modularité inclus.
- [ ] `grep -rnE "ddl-auto: *(update|create)" backend/src/main` ne renvoie rien.
- [ ] `grep -rn "com.fasterxml.jackson.databind" backend/src/main` ne renvoie rien.
- [ ] Chaque repository métier n'expose que des lectures avec `ownerId`.
- [ ] Chaque nouvel endpoint a un test où un second utilisateur reçoit `404`.
- [ ] Aucune méthode `@Transactional` n'appelle `ModelGateway`, `EmbeddingModel` ou un processus externe.
- [ ] La migration s'applique sur une base vide et n'insère aucune matière ni aucun cours.
- [ ] Un cours sans chapitre et un cours sans document fonctionnent partout.

## Documentation officielle

- [Spring Boot](https://docs.spring.io/spring-boot/reference/) et [guide de migration vers Boot 4](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide)
- [Spring Security, CSRF et SPA](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html)
- [Spring Modulith](https://docs.spring.io/spring-modulith/reference/)
- [PostgreSQL](https://www.postgresql.org/docs/current/) et [Flyway](https://documentation.red-gate.com/fd)
