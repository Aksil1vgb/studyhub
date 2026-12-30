# Guide de StudyHub

Le détail de chaque fonction, l’import d’un dossier entier et les commandes pour développer. La présentation du projet est dans le [README](../README.md).

## Démarrer

1. Installe [Docker Desktop](https://www.docker.com/products/docker-desktop/) et ouvre-le.
2. Double-clique sur `Demarrer.cmd` (`sh demarrer.sh` sous Linux ou macOS). Le premier lancement télécharge les composants, dont LibreOffice et Tesseract, et peut prendre plusieurs minutes.
3. L'application s'ouvre sur <http://localhost:8090>. Crée ton compte.

L'assistant a besoin d'[Ollama](https://ollama.com/download), installé sur l'ordinateur et non dans Docker, pour utiliser la carte graphique. Au premier lancement, StudyHub propose trois modèles, avec leur taille et la mémoire nécessaire, et télécharge celui que tu choisis. `Modeles.cmd` (`sh modeles.sh` sous Linux ou macOS) repose la question quand tu veux. Tout le reste de StudyHub fonctionne sans Ollama.

### Ollama sous Linux

Ollama n’écoute que sur `127.0.0.1`, que le conteneur de StudyHub ne peut pas joindre. Fais-le écouter sur l’adresse du réseau de Docker, souvent `172.17.0.1` (`ip addr show docker0` la donne) : lance `sudo systemctl edit ollama`, ajoute les deux lignes ci-dessous, puis `sudo systemctl restart ollama`.

```ini
[Service]
Environment="OLLAMA_HOST=172.17.0.1"
```

N’utilise pas `0.0.0.0` : Ollama n’a pas de mot de passe, et il serait ouvert à tout ton réseau. Cette configuration n’a pas été essayée sur un vrai poste Linux.

### Tes données

`Arreter.cmd` arrête l'application et garde tes données.

Tes données sont dans deux volumes Docker : `studyhub_donnees` (la base) et `studyhub_fichiers` (les documents importés). **La commande `docker compose down -v` les efface.** Après une nouvelle livraison, relance `Demarrer.cmd` : il reconstruit l'application, met la base à jour et garde tes données.

Pour te protéger d'une panne, télécharge régulièrement une sauvegarde depuis Paramètres et garde-la ailleurs que sur cet ordinateur. Pour changer d'ordinateur : installe StudyHub, crée ton compte, puis restaure la sauvegarde.

Le fichier `.env` contient le mot de passe de la base : ne le supprime pas et ne le publie pas.

## Importer un dossier de cours entier

`Importer.cmd` range un dossier de cours d'un coup : matières, chapitres, cours et type de chaque document. Lance `Demarrer.cmd`, puis `Importer.cmd`, et connecte-toi avec ton compte dans la fenêtre qui s'ouvre. Il ne supprime rien, ne modifie pas ton dossier de cours, et peut être relancé : ce qui est déjà dans StudyHub n'est pas importé deux fois.

La répartition est décrite dans un fichier JSON à créer dans le dossier `import`. Il reste sur ton ordinateur, Git l’ignore :

```json
{
  "dossier": "%USERPROFILE%\\Desktop\\cours",
  "matieres": [{
    "nom": "Nom de la matière", "description": "", "couleur": "bleu", "icone": "book-open",
    "chapitres": [{ "titre": "Chapitre 1", "cours": [{ "titre": "Titre du cours", "documents": [
      { "fichier": "chemin/dans/le/dossier.pdf", "role": "COURS", "titre": "Diapos" }
    ] }] }]
  }]
}
```

Les rôles possibles sont `COURS`, `TD`, `TP`, `CORRECTION`, `ANNALE` et `ANNEXE`.

## Ce qui fonctionne

Livraison 1 : compte et connexion, matières (couleur, icône, ordre, archives), chapitres facultatifs, cours, recherche de cours, thème clair ou sombre.

Livraison 2 : import de plusieurs PDF, DOCX, PPTX, TXT ou Markdown à la fois (200 Mo par fichier), classement en cours, TD, TP, corrections, annales et annexes, lecteur de PDF qui reprend à la dernière page, lecture des TXT et Markdown, notes en Markdown enregistrées automatiquement, aussi à côté du lecteur.

Livraison 3 : tableau de bord (documents à reprendre, notes récentes, temps d'étude mesuré), sauvegarde complète en un fichier ZIP lisible sans StudyHub, restauration.

Livraison 4 : assistant qui discute avec un modèle installé sur ton ordinateur (historique, choix du cours et du modèle, réponse affichée au fil de l'eau, arrêt, réflexion facultative), page « Modèles d'IA » qui mesure la vitesse de chaque modèle et montre leurs réponses aux mêmes questions.

Livraison 5 : lecture automatique de chaque document importé (texte page par page, pages scannées lues par reconnaissance de caractères en français et en anglais, plan, définitions, théorèmes, exemples, exercices), écran de relecture à côté du document où tout se corrige, validation document par document ou cours par cours, recherche de passages supplémentaires par le modèle, affichage des DOCX et PPTX.

Livraison 6 : réponses tirées de tes documents validés, avec pour chaque passage le document, le chapitre, la page et l'extrait. Un clic ouvre le document à cette page. Si tes documents n'en parlent pas, l'assistant le dit, et ne répond avec ses propres connaissances que si tu le demandes.

Livraison 7 : IA en ligne, facultative (Paramètres, IA en ligne). Tu ajoutes un fournisseur avec ta clé, tu autorises les cours qu'il peut recevoir, tu fixes un plafond de dépense par mois. L'assistant propose alors trois modes : sur ton ordinateur, automatique ou en ligne. Un journal garde la trace de chaque envoi.

Sans fournisseur ajouté, rien n'est envoyé sur Internet. Avec un fournisseur, un cours ne part que si tu l'as autorisé pour lui. Le fournisseur facture son usage : fixe aussi une limite chez lui. Les clés et les autorisations ne sont pas dans les sauvegardes : après une restauration, il faut les redonner. Si tu changes `STUDYHUB_DB_PASSWORD`, les clés enregistrées deviennent illisibles.

Livraison 8 : synthèse de chaque cours et flashcards. L'IA locale les prépare d'après tes documents validés, chaque élément garde le passage dont il vient, et tout se modifie. Tu choisis les cartes que tu gardes, et tu peux écrire les tiennes. « Révisions du jour » te présente les cartes au bon moment : une carte difficile revient plus souvent. Sans Ollama, seule la rédaction automatique est indisponible.

Livraison 9 : QCM de chaque cours. L'IA locale écrit des questions sur quatre niveaux, de la connaissance au raisonnement approfondi, et ne garde que celles dont elle retrouve la réponse en relisant le cours sans la correction. Tu choisis les niveaux, le nombre de questions et le moment de la correction. Chaque choix est expliqué, chaque question garde le passage dont elle vient, et tu peux refaire seulement tes erreurs. Tu peux aussi écrire tes questions.

Depuis la 1.4, « Préparer les QCM », sur la page d’une matière, prépare plusieurs cours à la suite, par exemple pendant la nuit. Laisse l’ordinateur allumé, branché et sans mise en veille. Un cours en échec est sauté, et le bilan dit lequel.

Livraison 10 : exercices de chaque cours. StudyHub récupère les énoncés de tes TD, de tes annales et de tes cours sans les modifier, avec la correction de l'enseignant quand elle existe. Tu écris ta réponse, tu peux demander un indice ou faire relire ta réponse, puis tu affiches la correction : elle ne s'affiche jamais toute seule. L'IA locale peut rédiger la méthode, la correction et les erreurs classiques d'un exercice sans correction, et inventer de nouveaux exercices d'après ton cours. Elle résout alors l'exercice deux fois, et ne garde sa correction que si elle trouve la même réponse. Un exercice inventé passe un contrôle de plus, et n'entre dans un examen blanc qu'une fois sa correction modifiée par toi. Tu peux aussi écrire les tiens.

Livraison 11 : compréhension visuelle. Tu lis un mot lettre par lettre sur un automate et tu transformes un AFN en AFD, tu déroules un parcours de graphe, Dijkstra ou Kruskal, tu changes les processus ou le quantum d'un ordonnancement (FCFS, SJF, SRTF, tourniquet), tu compares FIFO, LRU et optimal en pagination, tu fais varier les paramètres d'une courbe, tu dérives un mot avec une grammaire et tu dévoiles un schéma pas à pas. Tu crées tes visuels avec un petit texte, ou l'IA locale en propose d'après ton cours : elle choisit les données de départ, StudyHub fait les dessins et les calculs. Tu peux aussi garder le lien d'une vidéo.

Livraison 12 : examens blancs et progression. Tu choisis les cours, le nombre de questions et d'exercices, la difficulté et la durée. Pendant l'examen, le chronomètre tourne, tes réponses s'enregistrent et rien ne montre la correction. À la fin, tu as ta note, l'analyse par cours et par niveau, tes erreurs corrigées et les cours à réviser. L'onglet « Progression » d'un cours et la page « Statistiques » montrent le statut de chaque cours, ce qui manque pour le maîtriser, tes lacunes, tes points forts et les révisions prévues.

Livraison 13 : finalisation. Trois visuels de plus : l'automate construit d'après une expression régulière, la traduction d'une adresse par segmentation, et une figure de géométrie dont tu déplaces les points. La page d'une matière montre où en est chaque cours. À la fin d'un import, un récapitulatif dit ce qui a été lu et ouvre la relecture. Les corrections sont retrouvées même quand un document réunit plusieurs feuilles de TD. L'application reste rapide avec beaucoup de documents.

Version 1.1 : exercices calculés. Dans l'onglet Exercices d'un cours, « Exercice calculé » tire un exemple au hasard et le corrige étape par étape, sans IA : parcours de graphe, Dijkstra, Kruskal, ordonnancement, remplacement de pages, segmentation et déterminisation. Ces exercices peuvent servir dans un examen blanc.

Version 1.2 : rangement de nouveaux cours. Dans « Mes matières », « Ranger de nouveaux cours » accepte jusqu'à 50 fichiers. L'IA locale lit leur début et propose pour chacun une matière, un chapitre, un cours et un type. Tu corriges ce que tu veux, puis tu valides : rien n'est créé avant. Sans IA, tu remplis les mêmes cases toi-même.

Version 1.3 : diaporama. Dans un document PDF, DOCX ou PPTX, « Diaporama » affiche une page à la fois en plein écran. Un clic, Espace, les flèches ou la molette changent de page, Échap quitte, et la lecture reprend à la même page.

Version 1.7 : notifications. La cloche en haut à droite de chaque page annonce ce qui s’est fini pendant que tu faisais autre chose : document analysé et à relire, QCM, synthèse, cartes et exercices prêts, réponse de l’assistant terminée, synchronisation avec le téléphone et son heure. Un échec y est aussi annoncé, avec sa raison. Un clic ouvre la page concernée. Les notifications restent 30 jours, sur l’ordinateur seulement.

Version 1.8 : reprendre où tu en étais. Quand tu quittes un QCM ou un exercice pas terminé, « Reprendre le QCM » ou « Reprendre l’exercice » s’affiche dans la colonne de gauche, sur toutes les pages. Tu retrouves la même question et le choix que tu avais coché. La croix retire ce raccourci sans rien effacer.

Limites : une formule, un schéma ou un tableau complexe est souvent mal lu, surtout sur une page scannée, et une écriture manuscrite n'est pas reconnue. Une réponse peut mal interpréter un passage pourtant bien cité : vérifie-le.

Une question ou une explication peut rester fausse malgré la seconde lecture : le passage du cours fait foi, et « Écarter cette question » la retire.

La correction de l'enseignant est retrouvée grâce au titre du document, au numéro de la feuille et au numéro de l'exercice. Si ce n'est pas la bonne, tu la retires en modifiant l'exercice. Une correction écrite par l'IA peut être fausse, surtout pour une démonstration : elle est toujours signalée. Une figure n'est pas recopiée dans l'énoncé, un lien ouvre le document à la bonne page.

Pas encore disponible : lecture des schémas d'un PDF. Les entrées de menu apparaissent quand la fonctionnalité existe.

## Développer

Prérequis : Java 21, Node 22.22 ou plus, Docker. Quatre tests du serveur lisent de vrais fichiers : ils demandent aussi LibreOffice, Poppler et Tesseract avec le français, les mêmes paquets que dans `backend/Dockerfile`.

| Action | Commande |
|---|---|
| Tests du backend (PostgreSQL lancé par Testcontainers) | `cd backend`, puis `mvnw verify` |
| Vérifier l'interface | `cd frontend`, puis `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` |
| Documentation de l'API | <http://localhost:8090/api/docs>, une fois connecté (fichier OpenAPI : `/api/openapi`) |

Le parcours complet dans un navigateur crée et supprime des matières. Il se lance sur une instance vide séparée, jamais sur la tienne :

```powershell
$env:STUDYHUB_PORT = "8091"
$env:STUDYHUB_OLLAMA_URL = "http://host.docker.internal:11435"
docker compose -p studyhub-test up -d --build --wait
cd e2e; npm ci; npm test; cd ..
docker compose -p studyhub-test down -v
```

Les parcours utilisent un faux Ollama et un faux fournisseur en ligne (`e2e/faux-ollama.mjs`, port 11435), lancé tout seul. Ferme ensuite ce terminal : les deux variables ne doivent pas servir à ton instance.

Pour mesurer la qualité des réponses avec les vrais modèles, sur des cours inventés, lance une instance vide **sans** la variable `STUDYHUB_OLLAMA_URL`, puis `node e2e/qualite/mesure.mjs` pour l'assistant, `node e2e/qualite/reviser.mjs` pour les synthèses, les cartes, les QCM et les exercices, ou `node e2e/qualite/ranger.mjs` pour le rangement de nouveaux fichiers. `docker compose -p studyhub-test logs backend` compte les propositions refusées et leur raison. À refaire après un changement de modèle, de prompt ou de découpage.

StudyHub n'est accessible que depuis ton ordinateur. Pour l'ouvrir ailleurs, il faut un serveur qui fournit le HTTPS devant lui, et `STUDYHUB_COOKIE_SECURE: "true"` dans les variables du backend de `compose.yaml`. Sans HTTPS, ton mot de passe circulerait en clair.

Ce qui a été vérifié, les mesures et les limites connues sont dans le [rapport de tests et de sécurité](rapport-tests-securite.md), les choix techniques dans les [décisions](decisions.md), les règles suivies par l’IA dans les [skills](skills.md).
