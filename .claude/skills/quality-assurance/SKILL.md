---
name: quality-assurance
description: Tests, sécurité et critères de fin de StudyHub avec JUnit, Testcontainers, WireMock, Vitest, Testing Library et Playwright, plus l'évaluation du RAG et des modèles. À utiliser pour écrire ou corriger un test, préparer une livraison, relire un changement, vérifier la sécurité, reproduire un bug ou décider si une fonctionnalité est terminée, même si la demande dit seulement « ça marche ? », « vérifie », « c'est fini ? » ou « corrige ce bug ». Les règles de conception restent dans les skills de chaque domaine.
---

# Qualité et validation de StudyHub

## Frontières

Ce skill décide : quel test, à quel niveau, avec quel outil, et quand un travail est terminé. Les règles testées viennent des autres skills. En cas de doute sur une règle, c'est le skill du domaine qui a raison.

## Choisir le niveau

| Ce qui peut casser | Test | Outil |
|---|---|---|
| Calcul : découpage, statut, moteur de simulation, notation | unitaire, sans Spring ni navigateur | JUnit, Vitest |
| SQL, contraintes, migration, recherche vectorielle | intégration sur un vrai PostgreSQL | Testcontainers, image `pgvector/pgvector:1.0.0-pg18` |
| Endpoint : statut, validation, propriété, CSRF | intégration HTTP | MockMvc et Spring Security Test |
| Appel d'un modèle ou d'un fournisseur | intégration, serveur simulé | WireMock |
| Frontières de modules | architecture | Spring Modulith |
| Composant : états, clavier, erreurs | composant | Testing Library, MSW |
| Parcours complet | quelques scénarios par livraison | Playwright, axe |
| Qualité des réponses de l'IA | évaluation, hors de la CI rapide | jeu de questions réelles |

H2 est exclu : il n'a ni le type `vector` de pgvector, ni `tsvector`, ni les index HNSW et GIN, donc les vraies migrations n'y passent pas. Il accepte aussi des valeurs que PostgreSQL refuse, comme un caractère NUL dans un texte extrait d'un PDF. Un test vert sur H2 ne prouve rien ici.

Modèles de tests complets : `references/tests-backend.md` et `references/tests-frontend.md`.
Sécurité et évaluation de l'IA : `references/securite-et-evaluation-ia.md`.

## Méthode

1. **Pars du risque.** Écris en une phrase ce que le test empêcherait. Si tu ne trouves pas, ne l'écris pas.
2. **Pour un bug, commence par un test qui échoue** pour la bonne raison, puis corrige.
3. **Vérifie que le test peut échouer.** Casse la règle un instant : si le test reste vert, il ne teste rien.
4. **Teste le comportement visible**, pas les méthodes privées ni le nombre d'appels internes.
5. **Exécute, puis rapporte ce qui a été observé** : commande, nombre de tests, échecs. « Ça devrait marcher » n'est pas un résultat.

Ne supprime, n'ignore et n'affaiblis jamais un test pour obtenir du vert. Si le test est faux, explique pourquoi avant de le changer.

## Cas obligatoires

- Ressource d'un utilisateur : le propriétaire la voit, un second utilisateur reçoit `404`, un anonyme `401`.
- Écriture : cas valide, entrée invalide, jeton CSRF absent.
- Structure flexible : cours sans chapitre, cours sans document, matière vide.
- Import : fichier trop gros, extension mensongère, PDF chiffré, PDF scanné, fichier vide.
- IA : modèle arrêté, JSON invalide, réponse coupée, cloud non autorisé.
- Temps : injecte une `Clock` et teste les frontières. Pas de `Thread.sleep`.

## Bonnes et mauvaises pratiques

**Assertion**

```java
// Mauvais : passe même si l'API renvoie le cours d'un autre
assertThat(response.getStatus()).isLessThan(500);

// Bon
mvc.perform(get("/api/subjects/{id}", id).with(user(other)))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("NOT_FOUND"));
```

**Simulation**

```java
// Mauvais : on simule ChatClient ; num_ctx peut manquer sans que rien ne casse
when(chatClient.prompt()).thenReturn(fake);

// Bon : on simule le serveur et on vérifie ce qui part vraiment sur le réseau
ollama.verify(postRequestedFor(urlEqualTo("/api/chat"))
        .withRequestBody(matchingJsonPath("$.options.num_ctx", equalTo("8192"))));
```

**Sélecteur**

```ts
// Mauvais : casse au moindre changement de style
container.querySelector('.btn-primary')
// Bon : ce que l'utilisateur perçoit, et l'accessibilité est vérifiée au passage
screen.getByRole('button', { name: 'Créer la matière' })
```

## Critères vérifiables : « terminé » veut dire

- [ ] Backend : `./mvnw verify` passe, tests `*IT` compris.
- [ ] Frontend : `npm run typecheck && npm run lint && npm test && npm run build` passe.
- [ ] Le parcours de la livraison passe dans Playwright, sans erreur dans la console.
- [ ] Les critères vérifiables du skill du domaine sont cochés, commandes exécutées.
- [ ] Aucun test ignoré sans ticket : `grep -rnE "@Disabled|\.skip\(|\.only\(" backend/src frontend/src e2e`.
- [ ] Aucun secret dans Git, aucune donnée réelle de cours dans les tests.
- [ ] Les limites connues sont écrites. Une fonctionnalité non branchée n'est pas présentée comme fonctionnelle.

La couverture sert à repérer du code oublié, pas d'objectif : 90 % de lignes exécutées sans assertion utile ne valent rien.

## Documentation officielle

- [Tests Spring Boot](https://docs.spring.io/spring-boot/reference/testing/index.html), [Testcontainers](https://java.testcontainers.org/), [WireMock](https://wiremock.org/docs/)
- [Tests Spring Security](https://docs.spring.io/spring-security/reference/servlet/test/index.html), [Spring Modulith](https://docs.spring.io/spring-modulith/reference/testing.html)
- [Vitest](https://vitest.dev/guide/), [Testing Library](https://testing-library.com/docs/queries/about/), [MSW](https://mswjs.io/docs/), [Playwright](https://playwright.dev/docs/intro)
- [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/), [OWASP Top 10 LLM](https://genai.owasp.org/llm-top-10/), [évaluation Spring AI](https://docs.spring.io/spring-ai/reference/api/testing.html)
