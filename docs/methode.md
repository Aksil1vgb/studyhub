# Comment ce projet a été fait avec une IA

StudyHub est aussi une expérience : jusqu'où peut-on aller en développant avec une IA, si on garde la main sur le but et sur les contrôles ?

## Qui a fait quoi

| Accyl | L'IA (Claude Code) |
|---|---|
| L'idée, et le cahier des charges complet | L'architecture, proposée puis soumise à validation |
| La demande d'écrire des règles de travail avant de coder | L'écriture de ces règles, sous forme de skills |
| La validation de la conception, puis de l'avancement pour lancer la suite | Le code, les migrations, les tests et la documentation |
| L'essai sur de vrais cours de L3 : 156 documents importés | La relecture page par page du texte extrait de ces documents, à la demande d'Accyl |
| Un bug trouvé en utilisant le diaporama | Sa correction, avec un test |
| Les demandes de changement : import des cours, rangement par l'IA, diaporama | Les essais, les mesures et le compte rendu de ce qui ne marche pas |
| La demande d'un contrôle complet avant la publication | Ce contrôle, qui a trouvé un défaut corrigé en 1.3.2 |

Le code n'a pas été relu ligne par ligne par une personne. Sa vérification repose sur les tests automatiques, les parcours dans un navigateur et l'usage réel.

## Les étapes

1. **Le but avant la technique.** Le cahier des charges décrit ce que l'application doit apporter : connaître, comprendre, maîtriser. Il fixe aussi des interdits, par exemple ne jamais faire passer une invention pour un extrait de cours.
2. **Les règles avant le code.** Six [skills](skills.md) décrivent comment travailler sur le serveur, l'interface, l'IA locale, les documents, la pédagogie et la qualité. Leurs exemples ont été compilés et testés. [CLAUDE.md](../CLAUDE.md) garde les règles courtes, à respecter à chaque fois.
3. **La conception, puis la validation.** Aucune ligne de l'application avant l'accord sur le dossier de conception.
4. **De petites livraisons.** Treize livraisons, puis des versions courtes. Chacune fonctionne, avec ses tests. Les dates sont dans le [journal](../CHANGELOG.md).
5. **Les choix par écrit.** Chaque décision est notée avec sa raison dans [decisions.md](decisions.md), pour que l'IA comme une personne sache pourquoi le code est ainsi.
6. **Mesurer au lieu de croire.** La qualité du modèle local a été notée réponse par réponse sur des cours inventés, et la vitesse sur une base remplie exprès.
7. **Essayer pour de vrai.** Les vrais cours ont montré des défauts que les tests ne voyaient pas.

## Comment on évite de faire confiance à l'IA les yeux fermés

- **L'IA qui développe** : 172 tests du serveur, 139 de l'interface et 13 parcours complets. Un bug est d'abord reproduit par un test.
- **L'IA dans l'application** : le serveur vérifie chaque citation, résout une seconde fois les questions sans la correction, et refuse ce qui ne passe pas. Les dessins et les calculs sont faits par du code testé, jamais par du code venu d'un modèle.
- **La personne a le dernier mot** : rien n'est utilisé avant la validation d'un document, et tout se corrige.

## Ce qui n'a pas marché du premier coup

- Les **exercices inventés** par le modèle local étaient trop souvent faux. Après deux séries d'essais, le résultat restait insuffisant. Ils portent donc un avertissement, sont exclus des examens, et des exercices calculés sans IA ont été ajoutés.
- Certaines **pages étaient mal lues** : lettres perdues dans des PDF, schémas transformés en texte sans suite. La relecture avant validation n'est pas une option décorative.
- Le **diaporama** cachait la page pendant un instant et perdait des clics. Aucun test ne le voyait, l'usage oui.
- Un **onglet resté ouvert** pendant une mise à jour affichait une erreur brute. Trouvé en parcourant l'application, pas par les tests.

## Le temps

Premier message le 23 décembre 2026 au soir, version publiée le 25 décembre 2026. C'est environ deux jours de calendrier, nuits comprises. Les heures de travail n'ont pas été mesurées, donc aucun chiffre n'est donné ici.

## Ce que ce projet montre

Une IA écrit vite, et se trompe avec assurance. Ce qui fait la différence, c'est un but clair, des règles écrites, des étapes courtes, des contrôles automatiques et quelqu'un qui essaie vraiment le résultat.
