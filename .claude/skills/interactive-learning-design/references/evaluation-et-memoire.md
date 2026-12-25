# Évaluation, mémorisation et maîtrise

## QCM

| Niveau | Ce qui est demandé | Exemple de forme |
|---|---|---|
| 1 Connaissances | rappeler | « Quelle condition définit… ? » |
| 2 Compréhension | expliquer, distinguer | « Laquelle de ces situations illustre… ? » |
| 3 Application | utiliser dans un cas nouveau | données jamais vues dans le cours |
| 4 Raisonnement | combiner, trouver l'erreur | « Quelle étape de cette preuve est fausse ? » |

Contrôles automatiques avant enregistrement, dans l'ordre :

1. entre 3 et 6 choix distincts après normalisation des espaces et de la casse ;
2. au moins un choix juste, et exactement un si la question est à réponse unique ;
3. une explication pour **chaque** choix ;
4. un passage source fourni au modèle, dont la citation figure sur la page ;
5. pas de « toutes les réponses ci-dessus » : les choix sont mélangés.

Une question refusée est régénérée une fois, puis écartée. Afficher 8 bonnes questions sur 10 demandées est normal ; l'interface le dit.

Les choix portent un identifiant stable. Le mélange change l'ordre affiché, jamais l'identifiant enregistré. Le serveur corrige : le front ne reçoit pas `correct` avant la réponse.

Réponses multiples : la règle de notation est choisie et affichée avant de commencer. Par défaut, tout juste ou zéro.

## Exercices

Ordre de priorité : TD fournis, exercices du cours, corrections d'enseignants, puis exercices générés. L'énoncé d'un enseignant n'est jamais reformulé.

Étapes : énoncé, tentative, indice (du plus léger au plus précis), correction, puis retour sur l'erreur. Demander la correction sans tentative est possible, mais enregistré comme « consulté » et non comme « réussi ».

Une correction par le modèle est une proposition : elle cite la partie de la réponse concernée, et l'utilisateur peut la contester. S'il existe une correction d'enseignant, elle fait référence.

## Flashcards et espacement

- Une carte pose une seule question. « Donner les quatre conditions de Coffman » devient quatre cartes ou une carte à trous.
- La réponse s'affiche après un effort de rappel, puis l'étudiant se note : à revoir, difficile, bien, facile.
- Algorithme : FSRS, calculé côté serveur dans le module `review`. La bibliothèque Java `io.github.open-spaced-repetition:fsrs` 1.0.0 existe sur Maven Central. Avant de l'adopter, compare ses résultats à ceux de `ts-fsrs` sur les mêmes suites de notes.
- Chaque révision est un événement jamais modifié (`flashcard_review`). L'échéance se recalcule à partir des événements.
- Les dates sont en UTC. Le « jour » de révision suit le fuseau de l'utilisateur.

## Examens blancs

Le serveur enregistre le début et la durée, et refuse les réponses après la fin avec une courte tolérance réseau. Chaque réponse est sauvegardée dès sa saisie : recharger la page ne perd rien. Indices et corrections sont refusés par l'API pendant l'épreuve. Le sujet est figé au démarrage, même si une question est modifiée ensuite.

## Statut de maîtrise

Règles proposées dans le dossier de conception, appliquées dans l'ordre :

1. **Non commencé** : aucune activité.
2. **En cours** : moins de 20 réponses évaluées.
3. **À réviser** : moins de 60 % sur les 20 dernières, ou retard de plus de 7 jours.
4. **Maîtrisé** : au moins 85 % sur les 20 dernières, un exercice ou un examen réussi, et des réussites espacées d'au moins 7 jours.
5. **En consolidation** : tout le reste.

Ouvrir un document ne fait jamais progresser un statut. Les seuils sont des paramètres, pas des constantes dispersées. L'interface montre la règle qui s'applique et ses données : « 14 bonnes réponses sur 20, dernière révision il y a 9 jours ».

Calcule ce statut dans une fonction pure, avec un test à chaque frontière : 19 et 20 réponses, 59 et 60 %, 84 et 85 %, 7 et 8 jours.
