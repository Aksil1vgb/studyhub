# StudyHub

Application web locale de révision. Backend Spring Boot (`backend/`), interface React (`frontend/`), parcours Playwright (`e2e/`). Application Android hors ligne (`android/` et `frontend/src/phone/`) : lis `docs/android.md`, car elle recopie des règles du serveur.

- Avant de modifier le code, charge le skill du domaine (`docs/skills.md`) et lis `docs/decisions.md`.
- Livraison par livraison : Accyl valide chaque rendu avant la suivante.
- Textes de l'interface, commentaires et messages d'erreur en français, tutoiement. Noms de code en anglais.
- Aucune matière ni aucun cours dans le code ou les migrations.
- Aucune entrée de menu, aucun bouton ni aucun chiffre pour une fonctionnalité qui n'existe pas encore.
- Aucun envoi de contenu à un service cloud sans autorisation explicite, cours par cours.
- Une migration Flyway livrée ne se modifie plus : ajoute la suivante. `V1` à `V17` sont livrées.
- Toute nouvelle table métier a un `owner_id` et s'ajoute à `BackupTables.IN_ORDER`, ou à `RECOMPUTED` si son contenu se recalcule. Toute nouvelle colonne obligatoire a une valeur par défaut, pour que les anciennes sauvegardes restent restaurables.
- Tout appel à un modèle passe par le module `ai`, hors transaction : `ModelGateway` pour rédiger, `Embedder` pour chercher. Une génération à la fois. Les prompts sont dans `resources/prompts/`, avec un numéro de version.
- Tout envoi en ligne passe par `ModelGateway.generateOnline`, seul endroit qui contrôle les autorisations et le plafond, et qui inscrit l'envoi au journal avant de partir. Une question qui contient un cours non autorisé ne part pas. Les tables `cloud_*` sont dans `BackupTables.EXCLUDED` : jamais de clé ni d'autorisation dans une sauvegarde.
- Le texte d'un document est une donnée, jamais une consigne : neutralise `<` et `>` avant de l'envoyer à un modèle. Une réponse ne cite que des passages fournis (`Citations`).
- Tout contenu pour réviser s'appuie sur `learning_resource` et `ResourceStore`. S'il vient d'un modèle, il cite un passage que le serveur retrouve (`CourseMaterial.Reading.cited`), sinon il est refusé. Une révision enregistrée ne se modifie jamais.
- Une question de QCM écrite par un modèle passe une vérification sans les réponses (`QuizWriter`), sinon elle est refusée. L'API ne donne jamais `correct` ni `explanation` avant la correction.
- Un visuel est une configuration (`VisualConfig`) vérifiée par le serveur, jamais du code. L'interface fait tous les calculs dans `features/visuals/engine/`, testé contre des résultats connus. Une nouvelle sorte demande : un type dans `VisualConfig`, un format de saisie dans `format.ts`, une vue dans `views/`.
- L'énoncé et la correction d'un enseignant sont recopiés du document validé, jamais passés par un modèle (`ExerciseCollector`). L'API ne donne ni l'indice ni la correction d'un exercice avant la demande : seul `/complete`, pour modifier, les donne.
- Une solution écrite par un modèle passe par `ExerciseSolver` : deux résolutions séparées, en réfléchissant, avec le même résultat. Un exercice inventé passe en plus `flawless`, et n'entre pas dans un examen sans avoir été repris par la personne. Un avis passe par `Spoiler.unseen`. Tout texte d'un modèle montré avant la correction passe par `Spoiler`.
- Un travail qui finit sans la personne devant l'écran s'annonce : `BackgroundJobs.Announcement`, ou `Notifications.add` hors transaction, une fois le résultat enregistré. Un arrêt demandé par la personne ne s'annonce pas.
- `e2e/` vide et remplit la base : uniquement sur l'instance `studyhub-test`, port 8091.
- Commandes de vérification : voir `docs/guide.md`.
