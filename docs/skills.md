# Skills du projet StudyHub

Claude Code charge automatiquement les skills de `.claude/skills/` quand il est ouvert dans ce dossier. Chaque skill se déclenche selon sa description, ou à la main avec `/nom-du-skill`.

## Rôles

| Skill | Décide | Ne décide pas |
|---|---|---|
| `springboot-architect` | modules, API, base, transactions, sécurité, travaux asynchrones, contrat SSE | modèles IA, écrans |
| `react-typescript-expert` | composants, données serveur, formulaires, accessibilité, thème | identité visuelle, contenu pédagogique |
| `local-ai-engineering` | modèle, options, routage LOCAL, AUTOMATIQUE ou CLOUD, autorisation d'envoi | extraction et recherche dans les cours |
| `rag-document-engineering` | import, OCR, découpage, embeddings, recherche, citations | modèle de chat |
| `interactive-learning-design` | forme des visuels, QCM, exercices, cartes et révisions | code technique de React ou de Spring |
| `quality-assurance` | tests, sécurité vérifiée, évaluation de l'IA, définition de « terminé » | architecture |

Une demande peut en utiliser plusieurs. « Corrige ce bug » charge souvent `quality-assurance` pour la méthode (un test qui échoue d'abord) avec le skill du domaine pour le correctif.

Trois skills officiels, copiés sans modification :

| Skill | Source | Usage |
|---|---|---|
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills), commit `719bc4d` | identité visuelle, typographie, couleurs |
| `skill-creator` | même dépôt, même commit | créer ou améliorer un skill |
| `react-best-practices` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills), commit `18e8440`, licence MIT | performance React |

`react-best-practices` se présente dans son en-tête sous le nom `vercel-react-best-practices`.

## En cas de conflit

1. Les demandes d'Accyl et le dossier de conception.
2. Les six skills du projet.
3. Les skills officiels.

Dans `react-best-practices`, ignore donc ce qui suppose Next.js (Server Components, Server Actions, `next/dynamic`) et SWR. StudyHub utilise Vite et TanStack Query.

## Versions de référence

Relevées le 23 décembre 2026. Celles marquées ✓ ont été compilées et testées ensemble par le banc d'essai.

| Backend | Version | | Frontend | Version | |
|---|---|---|---|---|---|
| Java | 21 | ✓ | Node | 22.22 ou plus | ✓ |
| Spring Boot | 4.2.1 | ✓ | React | 19.3.1 | ✓ |
| Spring AI | 2.1.1 | ✓ | TypeScript | 6.0.3 | ✓ |
| Spring Modulith | 2.2.0 | ✓ | Vite | 8.4.5 | ✓ |
| Flyway | 12.11.0 | ✓ | Vitest | 5.1.2 | ✓ |
| Testcontainers | 2.0.5 | ✓ | Tailwind CSS | 4.3.5 | ✓ |
| PDFBox | 3.0.8 | ✓ | React Router | 8.5.5 | ✓ |
| WireMock | 3.13.3 | ✓ | TanStack Query | 5.108.9 | ✓ |
| PostgreSQL | 18 | ✓ | Zod | 4.6.7 | ✓ |
| pgvector | 1.0.0 | ✓ | MSW | 3.0.13 | ✓ |
| | | | typescript-eslint | 8.77.0 | ✓ |
| | | | React Flow | 13.1.0 | |
| | | | Recharts | 3.11.3 | |
| | | | react-pdf | 11.1.0 | |
| | | | KaTeX | 0.19.1 | |
| | | | Playwright | 1.66.1 | |

Contraintes connues :

- Spring AI 2.1 exige Spring Boot 4.2.
- `typescript-eslint` 8.77 refuse TypeScript 6.1 et plus.
- `openapi-typescript` 7.13 demande TypeScript 5. Ne l'ajoute pas au projet, lance-le de façon isolée avec `npx`.
- MSW 3 a renommé `onUnhandledRequest` en `onUnhandledFrame`.
- `spring.ai.retry.max-attempts: 1`, sinon un Ollama arrêté bloque l'utilisateur plus de dix minutes.

## Vérifier les skills

```bash
python3 tools/verify-skills/verify.py          # structure et liens
python3 tools/verify-skills/verify.py --run    # et compilation, puis tests des exemples
```

La seconde commande demande Java 21, Maven, Node 22.22+, Docker, `ocrmypdf` et la langue `tesseract-ocr-fra`. Relance-la après toute modification d'un exemple de code. Sous Windows, le plus simple est WSL avec Docker Desktop. `tools/verify-skills/` est un banc d'essai, pas l'application.

Chaque skill du projet contient aussi un cas dans `evals/`, avec la demande et les critères, à rejouer avec `skill-creator`.

## Résultats du 23 décembre 2026

- **Exemples de code** : 38 tests réussis, 24 côté Java et 14 côté React, sur un vrai PostgreSQL avec pgvector. Ollama et le fournisseur cloud étaient simulés.
- **Demandes représentatives** : 38 critères sur 39 avec les skills, 31 sur 39 sans. Un seul essai par cas, noté par l'auteur des skills : c'est une indication, pas une mesure statistique.
- **Choix du skill** : 20 demandes courtes sur 20 orientées comme prévu, à partir des seules descriptions. C'est une simulation, pas le déclenchement réel dans Claude Code.
- **Corrigé après ces essais** : couleur en dur dans une boîte de dialogue, erreur sur H2, JSON coupé confondu avec un modèle arrêté, origine de la réponse et cours bloquants absents de la passerelle IA.

Non testé : les vrais modèles Ollama et la carte graphique, la conversion LibreOffice, Playwright, le déclenchement réel sur le PC d'Accyl.
