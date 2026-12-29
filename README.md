# StudyHub

Une application web qui transforme tes propres cours en outil de révision : réponses avec leur source, synthèses, flashcards, QCM, exercices, schémas interactifs et examens blancs. **Tout tourne sur ton ordinateur, IA comprise.**

![Tableau de bord de StudyHub](docs/captures/tableau-de-bord.png)

> Projet full stack développé avec une IA (Claude Code) et supervisé par moi, [Accyl](https://github.com/Aksil1vgb), étudiant en L3 Informatique. Le code a été écrit par l’IA. L’idée, le cahier des charges, les validations et l’essai sur de vrais cours viennent de moi. [Comment on a travaillé](docs/methode.md).

Sommaire : [L'idée](#lidée) · [Ce que fait l'application](#ce-que-fait-lapplication) · [L'installer chez toi](#linstaller-chez-toi) · [Technologies](#technologies) · [Architecture](#architecture) · [Fait avec une IA](#fait-avec-une-ia) · [Sécurité](#sécurité) · [Limites](#limites)

## L'idée

Mes cours étaient des PDF rangés dans des dossiers. Les relire ne suffit pas pour réussir un examen : il faut retenir, comprendre, puis s'entraîner. StudyHub part des documents et accompagne ces trois étapes.

Trois règles guident tout le projet :

- **Tes cours restent chez toi.** Aucun compte en ligne, aucun abonnement. L'IA en ligne existe, mais elle est facultative et demande ton accord cours par cours.
- **Une réponse montre d'où elle vient.** Chaque réponse tirée de tes documents cite le document, la page et l'extrait. Si tes cours n'en parlent pas, l'assistant le dit.
- **L'IA se trompe, donc on la contrôle.** Le serveur vérifie les citations, une question de QCM est résolue une seconde fois sans la correction, et les calculs sont faits par du code testé.

L'application est livrée vide et ne connaît aucune matière : elle sert autant pour le droit ou la biologie que pour l'informatique.

## Ce que fait l'application

| Étape | Fonctions |
|---|---|
| Ranger | Matières, chapitres et cours. Import de PDF, DOCX, PPTX, TXT et Markdown. L'IA peut proposer où ranger de nouveaux fichiers |
| Lire | Lecteur de PDF, diaporama en plein écran, notes à côté du document |
| Relire | Texte extrait page par page, pages scannées lues par OCR, plan, définitions, théorèmes et exercices repérés. Tu corriges, puis tu valides |
| Retenir | Synthèse de chaque cours, flashcards avec répétition espacée (FSRS-6, l'algorithme actuel d'Anki) |
| Comprendre | Assistant qui répond d'après tes documents. Automates, graphes, ordonnancement, pagination, courbes et grammaires à manipuler pas à pas |
| S'entraîner | QCM sur quatre niveaux, exercices de tes TD avec leur correction, exercices calculés et corrigés étape par étape sans IA |
| S'évaluer | Examens blancs chronométrés et notés, statistiques, cours à réviser |
| Protéger | Sauvegarde complète en un fichier ZIP, restauration |

| Réponse avec ses sources | QCM corrigé |
|---|---|
| ![Réponse de l'assistant avec les passages cités](docs/captures/reponse-sourcee.png) | ![Correction d'une question de QCM](docs/captures/qcm-correction.png) |
| **Automate à dérouler** | **Relecture du texte extrait** |
| ![Automate lu lettre par lettre](docs/captures/automate.png) | ![Texte extrait à côté du document](docs/captures/relecture.png) |

Les captures montrent des cours inventés et de fausses réponses d'IA, fixes, utilisés pour les tests. Le détail de chaque fonction est dans le [guide](docs/guide.md).

## L'installer chez toi

Tu obtiens une application vide, avec ton compte et tes documents, sur ton ordinateur seulement.

**Il te faut**

- Windows 10 ou 11, Linux ou macOS. L'application a été utilisée sous Windows 11. Le script pour Linux et macOS a seulement été essayé dans un environnement Linux.
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (ou Docker avec Compose sous Linux), environ 5 Go de disque libre, et 8 Go de mémoire au minimum.
- Pour l’IA : [Ollama](https://ollama.com/download), 4 à 10 Go de disque de plus selon le modèle, et de préférence une carte graphique. Sans carte graphique, l’IA marche mais elle est lente. Sans Ollama, le reste fonctionne.

**1. Récupère le projet**

```bash
git clone https://github.com/Aksil1vgb/studyhub.git
cd studyhub
```

Sans Git : bouton vert « Code », puis « Download ZIP », et décompresse le dossier.

**2. Lance-le**

- Windows : ouvre Docker Desktop, puis double-clique sur `Demarrer.cmd`. Ensuite, `Icone.cmd` pose sur le bureau une [icône](docs/application-windows.md) qui démarre tout, Docker compris.
- Linux ou macOS : `sh demarrer.sh`

Le premier lancement télécharge et construit tout, ce qui peut prendre une dizaine de minutes. Le mot de passe de la base est tiré au hasard et reste dans le fichier `.env`, sur ton ordinateur.

**3. Choisis ton modèle d'IA**

Au premier lancement, StudyHub te demande quel modèle télécharger. Rien n'est téléchargé sans ta réponse.

| Choix | Téléchargement | Carte graphique | Pour qui |
|---|---|---|---|
| `qwen3.5:4b` | 3,3 Go | 6 Go | Le plus léger, à prendre aussi sans carte graphique. Moins juste dans nos essais |
| `qwen3:8b` | 5,2 Go | 8 Go | **Conseillé.** Le plus essayé avec StudyHub |
| `qwen3:14b` | 9,3 Go | 12 Go ou plus (estimation) | Pas essayé avec StudyHub |
| Aucun | | | Tout marche, sauf ce que l'IA rédige ou cherche |

Avec un modèle, StudyHub télécharge aussi `qwen3-embedding:0.6b` (0,6 Go), qui cherche dans tes documents. Pour changer d'avis plus tard : `Modeles.cmd`, ou `sh modeles.sh`. Sous Linux, Ollama demande [un réglage de plus](docs/guide.md#ollama-sous-linux) pour que StudyHub puisse le joindre.

**4. Ouvre <http://localhost:8090>** et crée ton compte. **Paramètres > Modèles d'IA** montre les modèles trouvés et mesure leur vitesse.

**5. Fais travailler l'IA sur tes documents**

1. Crée une matière et un cours, puis importe tes fichiers. Ou utilise « Ranger de nouveaux cours » pour que l'IA propose le rangement.
2. Ouvre l'analyse du document, corrige ce qui a été mal lu, puis valide. **L'IA n'utilise que les documents validés.**
3. Pose une question à l'assistant, ou prépare une synthèse, des cartes et un QCM depuis le cours.

Pour arrêter : `Arreter.cmd`, ou `docker compose stop`. Tes données sont conservées. **`docker compose down -v` les efface.**

## Technologies

| Partie | Choix |
|---|---|
| Interface | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, React Router, React Flow, react-pdf |
| Serveur | Java 21, Spring Boot 4, Spring Security, Spring AI, Flyway |
| Base de données | PostgreSQL 18 avec pgvector, pour la recherche par le sens |
| IA locale | Ollama, avec `qwen3:8b` et `qwen3-embedding:0.6b` par défaut. Les autres modèles installés sont proposés aussi |
| Documents | PDFBox, Poppler, Tesseract (OCR en français et en anglais), LibreOffice |
| Tests | JUnit, Testcontainers, WireMock, Vitest, Testing Library, Playwright, axe |
| Installation | Docker Compose, trois conteneurs |
| Application Windows | C23, API Windows, WebView2 |

## Architecture

```mermaid
flowchart LR
  N[Navigateur] -->|localhost:8090| F[nginx et interface React]
  F -->|/api| B[Serveur Spring Boot]
  B --> D[(PostgreSQL et pgvector)]
  B --> V[(Fichiers importés)]
  B -->|sur l'ordinateur| O[Ollama]
  B -.->|facultatif, avec accord| C[IA en ligne]
```

Le trajet d'un document, de l'import à une réponse :

1. **Lecture** : texte de chaque page, OCR si la page est scannée, puis repérage du plan et des passages.
2. **Validation** par la personne : rien ne sert à l'IA avant.
3. **Index** : le texte est découpé en passages, transformés en vecteurs sur l'ordinateur.
4. **Recherche** par le sens et par les mots. Si aucun passage n'est assez proche, aucun modèle n'est appelé.
5. **Rédaction** par le modèle local, puis contrôle des citations par le serveur.

| Dossier | Contenu |
|---|---|
| `backend/` | Serveur, un package par domaine (`ingestion`, `search`, `assistant`, `quiz`, `exam`…). Les consignes données aux modèles sont dans `resources/prompts/` |
| `frontend/` | Interface, un dossier par fonction. Les algorithmes des visuels sont dans `features/visuals/engine/` |
| `windows/` | Application Windows en C, bloquée sur certains PC faute de signature : elle démarre Docker Desktop, Ollama et StudyHub, puis l'affiche dans sa fenêtre. [Comment elle marche](docs/application-windows.md) |
| `android/` | Application Android hors ligne. [Comment elle marche](docs/android.md) |
| `e2e/` | Parcours complets dans un navigateur, et mesures de la qualité de l'IA |
| `docs/` | [Guide](docs/guide.md), [méthode](docs/methode.md), [décisions techniques](docs/decisions.md), [tests et sécurité](docs/rapport-tests-securite.md), [skills](docs/skills.md) |
| `.claude/skills/`, `CLAUDE.md` | Les règles que l'IA suit quand elle travaille sur le projet |

## Fait avec une IA

Ce projet montre aussi une façon de travailler avec une IA sans lui laisser le volant.

- **Qui a fait quoi** : j’ai eu l’idée, écrit le cahier des charges, validé la conception puis l’avancement, essayé l’application avec mes cours de L3, signalé un bug et demandé des changements. Claude Code a proposé l’architecture, écrit le code, les tests et la documentation, et fait les contrôles.
- **Méthode** : des règles écrites avant le code, treize livraisons courtes, des tests à chaque étape, et des mesures quand une intuition ne suffisait pas.
- **Temps** : du 23 décembre 2026 au soir au 25 décembre 2026, soit environ deux jours entre le premier message et la version publiée. C'est une durée de calendrier, nuits comprises : les heures de travail n'ont pas été comptées.

La méthode complète, avec ce qui a raté, est dans [docs/methode.md](docs/methode.md).

## Sécurité

Un audit interne a été fait pendant le développement. En résumé :

- toutes les adresses de l'API demandent une connexion, sauf celles qui servent à se connecter, et un test les essaie toutes ;
- jeton contre les requêtes venues d'un autre site, blocage après cinq mots de passe faux, mots de passe gardés sous forme d'empreinte ;
- le type d'un fichier est vérifié d'après son contenu, et les programmes de conversion ont une durée limitée ;
- le texte d'un document est traité comme une donnée, jamais comme une consigne, et aucun code écrit par un modèle n'est exécuté ;
- l'application n'est ouverte que sur ton ordinateur, pas sur le réseau ;
- les bibliothèques Java et JavaScript ont été comparées à la base de failles OSV.

**Personne d'extérieur n'a audité l'application.** Le détail, les vérifications et les limites sont dans le [rapport de tests et de sécurité](docs/rapport-tests-securite.md).

## Limites

- **Les exercices inventés par l'IA locale ne sont pas fiables** : au dernier essai, 5 sur 11 étaient entièrement justes. Ils portent un avertissement et n'entrent pas dans les examens blancs sans avoir été repris par toi. Les exercices de tes TD et les exercices calculés ne sont pas concernés.
- Une réponse peut mal interpréter un passage pourtant bien cité : l'extrait est toujours affiché, vérifie-le.
- Les formules, les tableaux et les schémas sont souvent mal lus, l'écriture manuscrite ne l'est pas, et certains PDF perdent des lettres comme « ff » ou « fi ». D'où l'étape de relecture.
- L'IA en ligne n'a été testée qu'avec un faux fournisseur.
- Une seule personne par installation. L'interface est en français.

## Licence

Le code est sous [licence MIT](LICENSE) : tu peux l’utiliser, le modifier et le partager, en gardant la mention de l’auteur. Trois skills de `.claude/skills/` viennent d’autres projets et gardent leur licence, indiquée dans [docs/skills.md](docs/skills.md).
