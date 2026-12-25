# Rapport de tests et de sécurité

StudyHub 1.3.2, 25 décembre 2026.

## Ce qui est testé

| Niveau | Contenu | Résultat |
|---|---|---|
| Serveur | 172 tests. Les tests d'API utilisent une vraie base PostgreSQL, vide à chaque lancement | Tous réussis |
| Interface | 139 tests, dont les calculs des visuels comparés à des résultats connus, et 150 exercices calculés de chaque type dont la correction est refaite par une autre méthode | Tous réussis |
| Application complète | 13 parcours dans un navigateur, sur grand et petit écran, avec un contrôle automatique d'accessibilité | Tous réussis |

Les modèles d'IA sont remplacés par de faux modèles dans ces tests. Ils prouvent que l'application contrôle ce qu'un modèle répond, pas que ses réponses sont bonnes. La qualité se mesure à part, avec les vrais modèles (dossier `e2e/qualite`).

## Vitesse

Mesurée dans un conteneur Linux, sans carte graphique, sur une base remplie exprès : 30 matières, 300 cours, 900 documents (40 500 pages), 22 500 passages indexés, 24 000 questions, 60 000 réponses, 30 000 cartes, 150 000 révisions.

| Écran | Avant la livraison 13 | Maintenant |
|---|---|---|
| Révisions du jour | 1,87 s | 0,13 s |
| Statistiques | 0,68 s | 0,30 s |
| Progression d'un cours | 0,62 s | 0,13 s |
| Recherche d'un passage par le sens, sans le temps du modèle | 0,45 s | 0,26 s |
| Autres écrans mesurés | | 0,07 s au plus |

Mémoire occupée après ces mesures : 366 Mo pour le serveur et 339 Mo pour la base, sans Ollama.

## Sécurité

| Risque | Protection | Vérification |
|---|---|---|
| Lire ou modifier les données sans être connecté | Toutes les adresses de l'API demandent une connexion, sauf les trois qui servent à se connecter | Un test essaie chaque adresse |
| Un autre site agit à ta place dans ton navigateur | Un jeton est exigé pour chaque modification, et le cookie de connexion ne part jamais depuis un autre site | Un test essaie chaque adresse qui modifie |
| Lire les données d'un autre compte | Chaque donnée a un propriétaire, contrôlé par le serveur | Tests de l'organisation, de l'assistant, de la recherche, de l'analyse, des examens et de l'IA en ligne |
| Deviner le mot de passe | Seule son empreinte est gardée. Cinq échecs bloquent la connexion pendant une minute | Tests |
| Un fichier piégé | Le type est vérifié d'après le contenu, la taille est limitée à 200 Mo, et la lecture a une durée maximale | Tests avec des fichiers invalides et abîmés |
| Un document qui donne des ordres à l'IA | Le texte d'un document est transmis comme une donnée. Le serveur refuse une citation qu'il ne retrouve pas dans le cours | Tests |
| Du code écrit par l'IA | Rien n'est exécuté : un visuel est une liste de données vérifiée, dessinée par StudyHub | Tests |
| Un cours envoyé sur Internet | Rien ne part sans fournisseur ajouté, sans accord pour ce cours et ce fournisseur, ni au-delà du plafond. Chaque envoi est inscrit dans un journal | Tests avec un faux fournisseur |
| Vol d'une clé d'API | Clé chiffrée dans la base, jamais renvoyée à l'interface ni mise dans une sauvegarde | Tests |
| Accès depuis le réseau | Seul cet ordinateur peut ouvrir l'application. La base et le serveur ne sont pas exposés | Configuration de `compose.yaml` |
| Une erreur qui révèle des détails internes | Les demandes vides ou vers un élément inconnu reçoivent un message normal, jamais une erreur interne | Un test essaie chaque adresse |

## Failles connues dans les bibliothèques

Les 168 bibliothèques Java et les 428 bibliothèques JavaScript, outils de développement compris, ont été comparées à la base publique [OSV](https://osv.dev) le 24 décembre 2026 : aucune n'a de faille connue. Le contrôle a d'abord été essayé sur une ancienne bibliothèque vulnérable, qu'il a bien signalée. Les images Docker de base (Linux, PostgreSQL, nginx, Java, LibreOffice, Tesseract) n'ont pas été contrôlées. De nouvelles failles peuvent être découvertes après cette date.

## Limites connues

- Aucune personne extérieure n'a audité l'application. Ce rapport décrit des contrôles faits pendant le développement.
- Sur ton ordinateur, la connexion à `localhost` n'est pas chiffrée. C'est sans risque tant que l'application n'est pas ouverte au réseau. Pour le faire, il faut le HTTPS : voir le [guide](guide.md#développer).
- Les documents ne sont pas chiffrés sur le disque, et une sauvegarde ZIP non plus. Qui a accès à ta session Windows peut les lire.
- Une consigne cachée dans un document peut encore influencer le texte d'une réponse. Elle ne peut pas déclencher d'action ni d'envoi : le modèle ne fait qu'écrire du texte.
- L'IA en ligne n'a été testée qu'avec un faux fournisseur, faute de clé.

## Qualité de l'IA

Mesurée sur le PC d'Accyl le 24 décembre 2026 avec qwen3:8b et quatre cours inventés pour l'essai, jamais avec de vrais cours. Les réponses ont été relues une à une. L'échantillon est petit : ce sont des tendances.

| Fonction | Version 0.12.0 | Version 1.0.0 |
|---|---|---|
| QCM | 14 questions gardées. La réponse marquée juste l'est dans les 14, mais 3 questions sont discutables, par leur formulation ou une explication | Pas mesurés à nouveau |
| Corriger un exercice donné | 3 corrections justes sur 3 | Pas mesuré à nouveau |
| Inventer un exercice | 7 exercices gardés sur 16 proposés, dont 3 entièrement justes | 5 gardés sur 16, dont 1 entièrement juste. Les 4 autres sont faux ou contestables, souvent parce que la question est mal posée |
| Avis sur une réponse fausse | L'erreur est bien expliquée dans 2 avis sur 6, et la bonne réponse était dévoilée dans 2 | L'erreur est expliquée, au moins en partie, dans 5 avis sur 6. Aucune solution complète n'est dévoilée, mais une valeur l'est dans 1 avis et une formule dans 2 |
| Visuels proposés | 5 gardés, tous valides, dont 3 utiles | 4 gardés, tous utiles |

La version 1.0.1 a été mesurée à nouveau sur deux fonctions :

- **Exercices inventés** : 11 gardés sur 16 proposés, dont 5 entièrement justes. Les autres sont faux, mal posés, ou accompagnés d'une remarque fausse.
- **Avis** : l'erreur est expliquée 3 fois sur 3, et le résultat final n'est jamais donné. Deux avis donnent l'étape manquante, et un conseil était trompeur.

**Les exercices inventés ne sont pas fiables avec ce modèle.** La version 1.0.1 affiche un avertissement sur chacun d'eux et les tient à l'écart des examens blancs. Les exercices recopiés des TD, avec la correction de l'enseignant, ne sont pas concernés. Depuis la version 1.1.0, StudyHub propose aussi des exercices calculés, sans modèle : leur correction ne dépend pas de l'IA.

### Rangement de nouveaux cours (version 1.2.0)

Mesuré sur le PC d'Accyl le 25 décembre 2026 avec qwen3:8b, dans une copie vide de StudyHub. Les propositions sont comparées au rangement fait à la main pour l'import. Seuls des nombres sont sortis de l'ordinateur.

| Mesure | Premiers fichiers | Autres fichiers |
|---|---|---|
| Matière existante retrouvée | 36 sur 40 | 35 sur 40 |
| Cours existant retrouvé | 26 sur 40 | 19 sur 40 |
| Type de document | 37 sur 40 | 36 sur 40 |
| Première matière nouvelle reconnue | 4 sur 12 | 8 sur 12 |
| Seconde matière nouvelle reconnue | 12 sur 12 | 12 sur 12 |

Les mêmes 24 fichiers de matières nouvelles servent aux deux essais. Compte environ 3 secondes par fichier.

**Le cours proposé est souvent à corriger, et une nouvelle matière proche d'une matière existante peut être confondue avec elle.** C'est pourquoi rien n'est créé avant la validation, et la matière peut être écrite avant de déposer les fichiers. Les consignes données au modèle ont été corrigées après des essais sur ces mêmes cours : avec d'autres cours, le résultat peut être un peu moins bon.
