---
name: rag-document-engineering
description: Chaîne documentaire et RAG de StudyHub - import de PDF, DOCX, PPTX, TXT et Markdown, extraction de texte, OCR français, détection du plan, des définitions et des exercices, relecture, découpage, embeddings, pgvector, recherche hybride, citations de pages. À utiliser dès qu'il est question d'importer un cours, d'extraire ou d'indexer un document, de chercher dans les cours, de poser une question sur un PDF ou d'afficher des sources, et pour diagnostiquer « il ne trouve pas la réponse », « il invente » ou « le PDF est vide ». Ne couvre ni le choix du modèle de chat (local-ai-engineering) ni la file de travaux et le stockage HTTP (springboot-architect).
---

# Documents et RAG dans StudyHub

## Frontières

Ce skill décide : extraction, OCR, structure détectée, découpage, modèle d'embedding, tables et requêtes vectorielles, contexte et citations.
Il s'appuie sur `IngestionQueue` et le contrat SSE de `springboot-architect`, et sur `ModelGateway` de `local-ai-engineering` pour générer.

## Décisions du projet

| Sujet | Décision | Raison |
|---|---|---|
| Extraction PDF | PDFBox 3, page par page | Le numéro de page est nécessaire aux citations |
| DOCX, PPTX | Conversion en PDF par LibreOffice sans interface, puis même chaîne | Un DOCX n'a pas de page fixe : le PDF produit sert de référence stable |
| TXT, Markdown | Lecture directe, `page = 1`, citation par section | Aucune page à inventer |
| Relecture | Rien n'est indexé avant la validation de l'utilisateur | Une extraction automatique n'est jamais parfaite |
| OCR | OCRmyPDF, `--skip-text -l fra+eng`, seulement si une page a peu de texte | L'OCR est lent et dégrade un texte déjà présent |
| Embeddings | `qwen3-embedding:0.6b`, 1024 dimensions, distance cosinus | Multilingue, assez léger pour le processeur, sous la limite de 2000 dimensions de l'index HNSW |
| Stockage | Table `chunk` gérée par Flyway, accès par `JdbcClient` | `owner_id` en vraie colonne, clés étrangères, suppression en cascade et recherche plein texte. `PgVectorStore` range tout dans un JSON |
| Recherche | Hybride : vecteurs et plein texte français, fusion RRF | Les vecteurs ratent les termes exacts (« lemme de l'étoile », `SIGCHLD`) |
| Réponse | Citations `[S1]` contrôlées côté serveur | Un modèle peut inventer une source |

## Chaîne d'ingestion

1. **Contrôler** : taille, type détecté sur le contenu et non sur l'extension, nombre de pages, doublon SHA-256, PDF chiffré refusé avec un code clair.
2. **Stocker** l'original, consultable même si la suite échoue.
3. **Convertir** DOCX et PPTX en PDF.
4. **Extraire** page par page. Sous 50 caractères utiles, la page est candidate à l'OCR.
5. **OCR** des seuls documents concernés, avec un délai maximal. Garder l'information « page issue de l'OCR ».
6. **Analyser** : plan, définitions, théorèmes, méthodes, exemples, exercices. Chaque élément a le statut `PROPOSED` et ses pages.
7. **Faire relire** à côté du PDF : `PROPOSED` devient `VALIDATED` ou `REJECTED`. L'utilisateur peut tout corriger.
8. **Découper, vectoriser** par lots de 32 hors transaction, puis **remplacer** les fragments en une transaction.

Une nouvelle version du fichier crée une ligne `document_version` et relance la chaîne. Les contenus générés depuis l'ancienne version sont signalés « source modifiée », pas supprimés.

Code et SQL : `references/ingestion.md`. Détection du plan et des notions : `references/analyse-structure.md`. Recherche, contexte et citations : `references/recherche-et-citations.md`.

## Règles qui évitent les erreurs silencieuses

- **Question et document ne sont pas vectorisés pareil.** Qwen3-Embedding attend une consigne en anglais devant la question, et rien devant les documents.
- **Un index = un modèle.** `embedding_model` est stocké et filtré. Comparer des vecteurs de deux modèles donne des scores plausibles et faux.
- **Changer de modèle = migration + réindexation complète**, jamais un simple changement de configuration.
- **La provenance a trois valeurs** : `COURSE` (avec document et page), `AI` (complément généré), `EXTERNAL`. Un contenu sans passage source vérifié ne peut pas être `COURSE`.
- **Le filtre `owner_id` est dans les deux branches** de la recherche hybride.
- **« Je ne trouve pas » est une bonne réponse.** Sans fragment pertinent, on n'appelle pas le modèle.
- **Le texte d'un cours est une donnée**, jamais une consigne. Voir l'injection de prompt dans `local-ai-engineering`.

## Bonnes et mauvaises pratiques

**Filtrage**

```sql
-- Mauvais : les 8 plus proches de toute la base, puis filtre. Fuite possible, et souvent 0 résultat
SELECT * FROM (SELECT * FROM chunk ORDER BY embedding <=> :q LIMIT 8) t WHERE owner_id = :owner;

-- Bon : le filtre fait partie de la recherche
SELECT * FROM chunk WHERE owner_id = :owner ORDER BY embedding <=> :q LIMIT 8;
```

**Opérateur et index**

```sql
-- Mauvais : <-> (distance L2) n'utilise pas un index vector_cosine_ops, donc parcours complet
ORDER BY embedding <-> :q

-- Bon
ORDER BY embedding <=> :q
```

**Diagnostic**

```text
Mauvais : « il invente » → on change de modèle de chat.
Bon : on affiche les fragments retrouvés. Si la bonne page n'y est pas, le problème est
      l'extraction, le découpage ou la recherche. Si elle y est, c'est le prompt ou le modèle.
```

## Critères vérifiables

- [ ] Rappel@8 ≥ 0,85 sur au moins 30 questions réelles avec leur page attendue. Mesuré avant et après chaque changement de découpage ou de modèle.
- [ ] Réindexer deux fois une version laisse le même nombre de fragments.
- [ ] Un test avec deux utilisateurs prouve qu'aucun fragment de l'autre ne sort, même avec un texte identique.
- [ ] Un document non validé ne produit aucun fragment.
- [ ] Un PDF scanné en français devient cherchable.
- [ ] `EXPLAIN` montre `chunk_embedding_idx` sur une base volumineuse. Sur quelques lignes, PostgreSQL choisit avec raison un parcours complet.
- [ ] Toute citation renvoyée correspond à un fragment fourni au modèle.
- [ ] Une question hors du cours répond « non trouvé » sans source.

## Documentation officielle

- [pgvector](https://github.com/pgvector/pgvector) et [recherche plein texte PostgreSQL](https://www.postgresql.org/docs/current/textsearch.html)
- [Spring AI, embeddings Ollama](https://docs.spring.io/spring-ai/reference/api/embeddings/ollama-embeddings.html)
- [Qwen3-Embedding](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B)
- [PDFBox](https://pdfbox.apache.org/), [LibreOffice en ligne de commande](https://help.libreoffice.org/latest/en-US/text/shared/guide/start_parameters.html), [OCRmyPDF](https://ocrmypdf.readthedocs.io/)
