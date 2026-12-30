# Décisions techniques

Conception validée par Accyl le 23 décembre 2026, avant la première ligne de code.

## Livraison 1

| Décision | Raison |
|---|---|
| Un chapitre est facultatif, et le supprimer conserve ses cours | Un cours ne doit jamais disparaître à cause d'un rangement |
| `owner_id` sur chaque table métier, garanti par des clés étrangères composites | La base refuse un cours dont le propriétaire diffère de celui de sa matière |
| `CourseCounter` est déclaré par `subject` et réalisé par `course` | Les matières affichent leur nombre de cours sans dépendre du module des cours |
| Réorganisation envoyée en une seule requête, avec la liste complète | Pas d'ordre à moitié enregistré. Une liste périmée est refusée (409) |
| Session par cookie et jeton CSRF, blocage d'une minute après cinq échecs | Aucun jeton lisible par une faille XSS |
| Application publiée sur `127.0.0.1` seulement | Invisible depuis le réseau de l'université |
| Déplacement à la souris, ou « Monter » et « Descendre » au clavier | Le déplacement au clavier de dnd-kit perdait le focus entre deux chapitres |
| Types de l'API écrits à la main dans `lib/types.ts` | Quatre types pour l'instant. La génération depuis OpenAPI, prévue par le skill, est à mettre en place quand l'API grandit |
| Le message `detail` du serveur est affiché tel quel | Il est rédigé en français pour l'utilisateur. La propriété `code` reste disponible pour le programme |

## Livraison 2

| Décision | Raison |
|---|---|
| Fichiers dans un volume Docker, nommés par identifiant | Le nom d'origine ne touche jamais au système de fichiers. Un volume est plus rapide et plus fiable qu'un dossier Windows monté |
| Format reconnu d'après le contenu, pas d'après l'extension | Un programme renommé en `.pdf` est refusé |
| Un PDF que PDFBox ne sait pas lire est accepté, sans nombre de pages | Un autre lecteur peut l'ouvrir, et l'original ne doit pas être perdu. Un PDF protégé par mot de passe est refusé, car il ne pourra pas être analysé |
| Une requête par fichier, l'un après l'autre | Un échec n'empêche pas les autres |
| Doublon refusé dans un même cours, accepté dans un autre | Un même polycopié peut servir à deux cours |
| Table `document_version` dès maintenant, avec une seule version par document | Les citations des livraisons suivantes désigneront une version précise. Remplacer un fichier viendra avec l'analyse |
| Un déclencheur SQL note les fichiers à effacer, une tâche les efface chaque minute | Couvre les suppressions en cascade, et rien n'est effacé si la transaction échoue |
| Notes avec numéro de version | Deux onglets ouverts ne s'écrasent pas en silence |
| `react-pdf` et les fichiers de pdf.js servis par l'application | Aucun appel à un site extérieur. La règle `wasm-unsafe-eval` de la CSP sert aux images des PDF scannés |
| `react-markdown` sans HTML, images distantes remplacées par leur texte | Aucun script ne s'exécute et aucun site n'est prévenu de la lecture |
| Dernière page lue gardée dans le navigateur | C'est un confort de lecture, pas un indicateur de progression |
| Rôle proposé d'après le nom du fichier | Toujours modifiable avant l'import |

## Livraison 3

| Décision | Raison |
|---|---|
| Une seule archive ZIP pour sauvegarder et exporter | Les données exactes sont en JSON pour StudyHub, les documents et les notes sont rangés par matière pour une lecture sans StudyHub |
| Restaurer remplace tout, dans une seule transaction | Une fusion créerait des doublons difficiles à comprendre. Une archive abîmée est refusée avant tout changement |
| Copie automatique des données avant chaque restauration | Une erreur de fichier reste réparable. Seule la dernière copie est gardée |
| Empreinte SHA-256 de chaque document vérifiée avant de restaurer | Une clé USB abîmée ne remplace pas de bons documents par des mauvais |
| Le mot de passe et la clé `.env` ne sont pas dans la sauvegarde | Le fichier peut être rangé n'importe où. Il contient quand même tes cours et tes notes en clair |
| Tables recopiées de façon générique, liste vérifiée par un test | Oublier une nouvelle table dans les sauvegardes fait échouer les tests |
| Préparation de l'archive avant le téléchargement | Une erreur s'affiche au lieu de donner un fichier tronqué |
| Rappel après 14 jours sans sauvegarde téléchargée | Une sauvegarde automatique dans Docker disparaîtrait avec le reste en cas de panne |
| Temps d'étude compté si la page est visible, arrêté après 5 minutes sans action | Mesure simple et explicable. La limite est affichée sous le graphique. Il disparaît avec le cours supprimé |
| Dernière page lue gardée en base, et non plus dans le navigateur | Elle sert au tableau de bord et suit les sauvegardes |
| Graphique de la semaine en HTML, sans Recharts | Sept barres ne justifient pas une bibliothèque. Recharts viendra avec les statistiques |
| Le tableau de bord n'affiche ni progression ni révisions | Ces données n'existent pas encore |

## Livraison 4

| Décision | Raison |
|---|---|
| Ollama sur Windows, hors de Docker | Accès direct à la carte graphique. Le backend le joint par `host.docker.internal`, et il n'écoute que sur cet ordinateur |
| Une seule passerelle vers les modèles, une génération à la fois | Deux modèles ne tiennent pas ensemble dans 8 Go. Chaque appel est tracé sans son texte |
| Les modèles « cloud » d'Ollama sont ignorés et refusés | Ils s'exécutent à distance, ce que rien n'indiquerait clairement |
| Ollama arrêté est un état normal, pas une erreur | Les conversations restent lisibles, et la question déjà posée n'est pas perdue |
| Question enregistrée d'abord, réponse demandée ensuite | Une panne ou un modèle absent se corrige avec « Demander la réponse » |
| Lecture bloquante sur un fil virtuel, envoi par `SseEmitter` | Se lit comme du code séquentiel. L'attente du tour et l'arrêt sont plus simples à garantir qu'en réactif |
| Arrêter garde le début de la réponse | Rien de ce qui a été affiché ne disparaît |
| Quitter l'assistant n'arrête pas la réponse (1.5.1) | Avant, changer de page la coupait, et la conversation restait « en cours » jusqu'au premier morceau de texte. Au retour, la page suit la même réponse. Seul « Arrêter » l'arrête |
| Contexte de 8 192 jetons, échanges les plus anciens retirés | Un contexte plus grand déborderait sur le processeur. La conversation complète reste enregistrée |
| Réflexion facultative et jamais affichée | Elle allonge l'attente. Ce brouillon peut contredire la réponse finale |
| Chaque réponse garde la liste des cours utilisés, même supprimés | Nécessaire pour les autorisations d'envoi en ligne de la livraison 7 |
| Comparatif : vitesse mesurée, réponses montrées à côté de la réponse attendue, aucune note | Une note automatique sur quatre questions serait trompeuse |
| Le modèle est déchargé avant sa mesure | Sinon le temps de chargement serait nul pour un modèle déjà en mémoire |
| Pas d'assistant quand un comparatif tourne | Les deux se gêneraient et fausseraient les mesures |
| `qwen3:8b` par défaut | Mesuré sur le PC le 24 décembre 2026 : 51 jetons par seconde, entièrement sur la carte graphique, réponses justes. `qwen3.5:4b` est plus rapide (63), mais s'est trompé sur la pile et les registres. `deepseek-r1:8b` (48) réfléchit à chaque question |
| Attente de 12 minutes au maximum | Le tout premier lancement a dépassé six minutes, le temps que le pilote prépare la carte. Ensuite, 12 secondes |
| DeepSeek R1 a toujours la place de réfléchir | Il ignore `think=false` : avec une longueur normale, sa réponse est vide ou coupée |

## Livraison 5

| Décision | Raison |
|---|---|
| Analyse en arrière-plan, un document à la fois, file d'attente dans la base | Un arrêt de l'ordinateur ne perd rien : le document en cours est repris, et abandonné après trois arrêts |
| Le texte, le plan et les passages se relisent avant de servir. Un cours entier peut se valider d'un coup | Une extraction n'est jamais supposée juste, mais relire 200 documents un par un serait décourageant |
| Texte lu dans l'ordre du PDF, et non trié par position | Le tri par position mélange les colonnes. L'ordre du fichier est presque toujours celui de la lecture |
| Poppler et Tesseract appelés directement, sans OCRmyPDF | Seul le texte est utile. OCRmyPDF ajoute Python et Ghostscript pour produire un PDF que l'original remplace déjà |
| DOCX et PPTX convertis en PDF par LibreOffice | Même numéro de page à l'écran, dans l'analyse et dans les citations. La copie se refait si elle manque |
| Programmes extérieurs avec durée limitée, dossier provisoire propre et aucun argument tiré du nom du fichier | Un fichier abîmé ou piégé ne bloque pas l'application |
| Passages repérés par leur intitulé, sans modèle | Immédiat, identique à chaque fois, et le texte est une copie exacte |
| Recherche par le modèle seulement à la demande. Il donne le début et la fin d'un passage, StudyHub le recopie depuis la page | Le modèle ne peut pas ajouter un texte absent du document : une proposition introuvable est ignorée |
| Les corrections manuelles survivent, sauf si l'analyse est relancée | Relancer est une demande explicite, confirmée |

## Livraison 6

| Décision | Raison |
|---|---|
| Passages de 1 800 caractères au plus, coupés d'abord à la fin des pages | Une citation doit donner la bonne page. Un passage ne couvre plusieurs pages que si elles sont courtes, comme des diapositives |
| Recherche par le sens et par les mots, combinées par les rangs | Le sens retrouve une reformulation, les mots retrouvent un nom propre ou un symbole |
| Comparaison avec tous les passages, sans index HNSW | Quelques milliers de passages se comparent en quelques millisecondes, sans en manquer. À revoir au-delà de 100 000 |
| Documents préparés sur la carte graphique, questions sur le processeur | Mesuré sur la RTX 5060 : 16 passages en 0,5 s contre 47 s. Une question prend 0,1 s sur le processeur et ne risque pas de décharger le modèle de conversation |
| Seuil de ressemblance à 0,45 | Mesuré avec `e2e/qualite` : au moins 0,565 quand la réponse existe, 0,30 et 0,38 pour un sujet sans rapport. Un sujet voisin monte jusqu'à 0,74 : aucun seuil ne l'écarte, c'est la consigne donnée au modèle qui le fait |
| Index absent des sauvegardes | Il se recalcule seul après une restauration |
| Sans passage assez proche, aucun modèle n'est appelé | Sans passage, il ne pourrait que répondre de lui-même |
| Références vérifiées par le serveur, qui retire celles qui n'existent pas. Une réponse sans aucune citation est signalée | Un modèle peut inventer une référence. Une référence valide prouve que le passage existe, pas qu'il est bien compris : l'extrait est donc toujours affiché |
| Répondre avec les documents ou avec les connaissances du modèle, jamais les deux mélangés | On sait toujours d'où vient une réponse |
| Passages copiés avec la réponse | Elle reste vérifiable si le document est corrigé ou supprimé |
| Une question courte se cherche seule et avec la précédente | « Et en pratique ? » dépend du contexte, « C'est quoi un sémaphore ? » non |

## Livraison 7

| Décision | Raison |
|---|---|
| Un seul client, pour l'API « chat completions » d'OpenAI | Mistral, OpenAI, Anthropic, Google et DeepSeek l'acceptent. Aucun fournisseur n'est imposé, et aucune dépendance n'est ajoutée |
| Autorisation par cours et par fournisseur, contrôlée au dernier moment par le serveur | L'interface peut se tromper, l'envoi non. Un seul cours non autorisé bloque tout l'envoi |
| L'adresse d'un fournisseur ne se modifie pas | Une autorisation donnée pour une adresse ne doit pas servir à une autre |
| Mode automatique : en ligne pour une démonstration, une correction, une résolution ou une longue question, avec un cours autorisé | Règle simple, prévisible, et expliquée sous la réponse. Demander à un modèle de choisir coûterait du temps à chaque question |
| En automatique, retour sur l'ordinateur si le fournisseur échoue avant d'avoir écrit. En mode « En ligne », jamais sans clic | Le choix explicite est respecté |
| Les échanges sans cours restent sur l'ordinateur, sauf case cochée | Aucune autorisation de cours ne les couvre |
| Clé chiffrée avec le mot de passe de la base, exclue des sauvegardes | Protège la clé si la base ou une sauvegarde est copiée. Qui lit aussi le fichier `.env` peut la déchiffrer |
| Plafond mensuel calculé avec les prix saisis, estimés si le fournisseur ne donne pas l'usage | Une dernière réponse peut le dépasser un peu. La vraie limite se fixe chez le fournisseur |
| Fournisseurs proposés dans `presets.ts`, avec la date du relevé | Un raccourci de saisie, pas une dépendance : les prix changent, et tout autre fournisseur peut être ajouté |
| Recherche dans les documents toujours faite sur l'ordinateur | Seuls les passages utiles partent, jamais le fichier |
| Testé avec un faux fournisseur, pas avec un vrai | Il faudrait une clé payante |

## Livraison 8

| Décision | Raison |
|---|---|
| Un socle commun, `learning_resource`, pour les points de synthèse et les cartes | Cours, origine et source se gèrent une seule fois. Les QCM et les exercices s'y ajouteront |
| Le modèle doit citer une phrase du cours, que StudyHub cherche dans le document. Introuvable, la proposition est refusée | Un passage inventé ne peut pas apparaître. La phrase existe donc toujours, mais le modèle peut l'avoir mal comprise : elle reste à un clic |
| Définitions, propriétés, théorèmes, méthodes et exemples validés recopiés sans modèle | Aucune reformulation ne vaut le texte déjà relu |
| Objectifs déduits des points déjà vérifiés | Un cours énonce rarement ses objectifs. Chacun reprend la source du point qu'il désigne |
| Rédiger à nouveau garde les points écrits ou modifiés à la main, et n'enregistre qu'à la fin | Rien de personnel n'est perdu, et un arrêt ne laisse pas une synthèse à moitié remplacée |
| Un passage qui donne un ordre à une IA (« ignore les consignes ») ne justifie aucun contenu, contrôle fait par le serveur | Mesuré avec `qwen3:8b` : la consigne écrite dans le prompt ne suffisait pas, il en tirait une fausse erreur classique |
| Le modèle n'écrit pas d'explication sur les cartes, la personne peut en ajouter une | Mesuré : une explication sur `fork` inversait père et fils alors que la réponse était juste. Le passage du cours explique mieux, et il est exact |
| Une carte proposée attend un tri. Écartée, elle n'est plus proposée | Réviser une carte fausse l'ancre dans la mémoire |
| Rédaction par le modèle local seulement | Les documents entiers sont lus : les envoyer en ligne demanderait une autorisation plus large que celle de l'assistant |
| Répétition espacée FSRS-6, écrite ici en une fonction et comparée à `ts-fsrs` dans les tests | Algorithme actuel d'Anki. La bibliothèque Java apportait une seconde version de Jackson pour une centaine de lignes |
| Réglages par défaut, cible de 90 % de souvenir, un an au maximum, en jours entiers | Adapter les réglages à une personne demande plusieurs centaines de révisions |
| Une carte oubliée revient à la fin de la séance, puis le lendemain | Vérifie tout de suite que la réponse est retenue |
| Chaque révision est gardée, l'état de la carte se recalcule | L'algorithme pourra changer sans perdre l'historique. Le numéro attendu empêche un double envoi de compter deux fois |
| 20 nouvelles cartes par jour, tous cours réunis, réglable dans `application.yaml` | Chaque carte revient plusieurs fois : en commencer 100 le même jour remplit les semaines suivantes. Un bouton permet d'en apprendre plus |
| Aucun pourcentage de maîtrise, seulement des dates et des nombres de cartes | Le modèle de mémoire est une estimation, pas une note |
| Cartes et points affichés en texte simple, sans Markdown | `a*(a\|b)*` est une expression régulière, pas de l'italique |
| Import d'un dossier entier par un script qui suit un plan JSON, hors du code et de Git | La bonne répartition demande un choix humain, et l'application ne contient aucune matière prédéfinie. Le script passe par l'API, donc par les mêmes contrôles que l'interface |
| Le mot de passe se tape dans la fenêtre d'import, sans être affiché ni enregistré | Aucun secret dans un fichier ou une ligne de commande |

## Livraison 9

| Choix | Raison |
|---|---|
| Le modèle écrit les questions, puis répond à chaque question sans voir ses réponses, en réfléchissant depuis la 0.10.1. Seules les questions où il retrouve la même réponse sont gardées | Une question fausse apprend une erreur. Une réponse que le cours ne permet pas de retrouver est ambiguë ou fausse |
| Les questions gardées ne sont pas montrées pour être triées, contrairement aux cartes. On les écarte depuis la correction | Les relire avant de répondre donnerait les réponses |
| Une réponse à plusieurs choix est juste seulement si elle est complète | Un point partiel récompenserait le fait de tout cocher. Le nombre de bonnes réponses est exact, ce n'est pas un pourcentage de maîtrise |
| Une série garde une copie des questions posées | L'historique reste vrai si une question est modifiée ou supprimée ensuite |
| Les questions jamais posées passent en premier | Revoir les mêmes ferait retenir la réponse plutôt que le cours |
| Avant la correction, l'API ne donne ni les réponses ni les explications | La correction ne se dévoile jamais toute seule, même dans les outils du navigateur |
| Une diapo dont toutes les lignes sont reprises dans la suivante n'est pas lue | Sur les diapos animées d'un vrai cours, le modèle répétait les mêmes points jusqu'à la limite de sa réponse, et la réponse coupée était perdue |
| Une réponse inutilisable fait relire ses pages en deux moitiés. 3000 jetons au plus pour une réponse structurée | Une liste coupée au milieu ne se lit pas. Les pages restent signalées seulement si la plus petite partie échoue encore |

## Livraison 10

| Choix | Raison |
|---|---|
| Les énoncés viennent des passages « Exercice » validés, recopiés sans modèle | Un énoncé d'enseignant doit rester fidèle. Le modèle en changerait parfois une donnée |
| La correction est rapprochée par le numéro de l'exercice, dans le même document ou dans la correction du même titre. En cas de doute, aucune | Une mauvaise correction est pire que pas de correction |
| La réponse ne change plus une fois la correction affichée. Un nouvel essai la cache à nouveau | L'historique montre ce que la personne savait avant de lire la correction |
| La personne juge son résultat (réussi, en partie, pas réussi) | Un modèle local se trompe trop souvent pour noter une démonstration |
| L'avis de l'IA dit où regarder, sans donner le résultat | Demander de l'aide ne doit pas dévoiler la correction |
| Sans correction d'enseignant, le modèle réfléchit, résout l'exercice deux fois séparément, et la solution n'est gardée que si les deux réponses sont les mêmes (0.10.1) | En 0.10.0, relire sa propre solution ne suffisait pas : sur 7 exercices gardés, 1 seul était sans défaut |
| Un avis ou un indice qui contient un nombre ou une formule de la correction, encore inconnu de la personne, est retiré (`Spoiler`) | La consigne ne suffit pas à un petit modèle : 2 avis sur 3 dévoilaient le résultat |
| Le modèle résout en texte libre, puis un second appel range la solution | Essai de 8 problèmes avec qwen3:8b : il réfléchit aussi avec un format JSON imposé (6 justes sur 8, contre 4 sur 8 en texte libre), donc le format n'est pas la cause des erreurs. Trop peu d'essais pour trancher. Ce qui protège est la comparaison de deux résolutions : elles se contredisent sur les problèmes 5 et 7, ratés au moins une fois |
| Les textes écrits par la personne restent quand l'IA complète | Son travail passe avant celui du modèle |
| L'ordre des champs demandés au modèle est fixé (`JsonFormat`) | Il changeait à chaque démarrage, alors que le verdict doit venir après la vérification |
| Les questions et les exercices déjà écrits sont rappelés au modèle | Une seconde demande donnait les mêmes |
| Le journal compte les propositions refusées et leur raison, sans leur texte | Il faut savoir pourquoi un cours donne peu de questions avant de régler les prompts |

## Livraison 11 : compréhension visuelle

| Choix | Raison |
|---|---|
| Un modèle choisit la notion et les données de départ. Le code dessine et calcule | Un modèle se trompe dans un plus court chemin ou un temps d'attente. Un algorithme testé, non |
| L'expression d'une fonction est lue par un petit analyseur écrit pour StudyHub | Rien de ce qu'écrit un modèle ou une personne n'est exécuté comme du code |
| Un schéma perd les notions dont les mots ne sont pas dans les pages, et est refusé s'il en reste moins de trois | Un schéma inventé aurait l'air de venir du cours |
| Un modèle ne propose jamais de vidéo | Il invente des adresses. La personne ajoute le lien, StudyHub ne charge rien de ce site |
| Les essais ne sont pas enregistrés | On peut tout changer sans perdre l'exemple de départ. « Modifier » enregistre |
| Un visuel s'écrit avec un petit texte, par exemple « q0 a q1 » | Plus rapide au clavier qu'un éditeur graphique, et lisible par un lecteur d'écran |
| React Flow pour les réseaux. Pas de Recharts pour les courbes et le diagramme de Gantt | Déplacer des nœuds et zoomer justifient une bibliothèque. Une courbe et un Gantt tiennent en peu de SVG |
| Tourniquet : un processus qui arrive quand un autre est interrompu passe devant lui | Convention la plus courante, écrite à l'écran, car certains cours font l'inverse |

## Livraison 12 : examens blancs et progression

| Choix | Raison |
|---|---|
| L'examen puise dans les questions et les exercices déjà préparés. Aucun modèle ne travaille pendant l'examen | Le contenu a déjà été vérifié ou relu, et l'examen marche sans IA |
| Le chronomètre est tenu par le serveur. Une réponse trop tardive est refusée, et un examen oublié se termine à l'heure prévue | Fermer la page ou changer l'heure de l'ordinateur ne donne pas plus de temps |
| Une question vaut 1 point, un exercice 5. La personne évalue ses exercices, et la note s'affiche ensuite | Un modèle local se trompe trop pour noter une démonstration. Une note provisoire induirait en erreur |
| Une question sans réponse compte comme fausse | Comme dans un vrai examen, et comme dans les séries de QCM |
| Énoncés et corrections sont copiés au début de l'examen | Modifier ou supprimer une question ne change pas un ancien résultat |
| Un exercice sans correction ne peut pas être tiré | Il serait impossible de l'évaluer |
| Le statut d'un cours suit les règles validées avec la conception, écrites à l'écran | On doit pouvoir vérifier pourquoi un cours est « À réviser » |
| Ajout aux règles : sans entraînement depuis plus de 30 jours, un cours passe « À réviser » | Le cahier des charges demande de tenir compte de l'ancienneté des révisions |
| Aucun pourcentage de maîtrise. Les pourcentages affichés sont des réussites constatées, avec le nombre de réponses | Un chiffre de maîtrise serait inventé |
| Rien n'est enregistré pour la progression : tout se recalcule à partir des réponses | Aucun risque de désaccord entre un résultat et son résumé |
| Chaque module qui évalue des réponses les fournit par `EvaluationSource` | Le suivi ne connaît ni les QCM, ni les exercices, ni les examens |

## Livraison 13 : finalisation

| Choix | Raison |
|---|---|
| L'automate d'une expression régulière est construit par la méthode de Glushkov | Un état par lettre et aucune transition vide : l'automate reste petit et se lit mot à mot |
| `+` entre deux expressions veut dire « ou », comme `|` | C'est la notation des cours de théorie des langages. « Une fois ou plus » s'écrit `aa*` |
| Un document qui réunit plusieurs feuilles est découpé d'après ses titres « TD 3 » | Les numéros d'exercice recommencent à chaque feuille. Sans numéro de feuille sûr, aucune correction n'est rapprochée plutôt qu'une mauvaise |
| Compilation des requêtes de PostgreSQL désactivée (`jit=off`) | Mesuré : elle coûtait plus de temps que l'exécution |
| Recherche exacte dans les vecteurs, sans index approché | 0,26 s pour 22 500 passages. Un index approché peut oublier le bon passage |
| Un test parcourt toutes les adresses de l'API : connexion, jeton, erreurs, description | Une adresse ajoutée plus tard sans protection fait échouer les tests |
| Synthèses, cartes, QCM, exercices et visuels sont écrits par les modèles locaux seulement | Ils relisent des cours entiers : l'accord donné pour une conversation ne couvre pas un tel envoi |
| Un exercice inventé passe un troisième contrôle, qui cherche l'erreur dans l'énoncé et la solution | Mesuré avec qwen3:8b : 4 exercices gardés sur 7 avaient une réponse fausse, et les deux résolutions étaient d'accord sur l'erreur dans 3 cas |
| Un exercice inventé n'entre pas dans un examen blanc tant que la personne n'a pas modifié sa correction | S'évaluer contre une correction fausse fausserait aussi la progression |
| L'avis sur une réponse se fait en deux temps : une comparaison réfléchie, puis l'avis | Mesuré : en une seule fois, l'erreur n'était expliquée que dans 2 avis sur 6 |
| Une remarque d'un avis qui contient une valeur ou un chemin que la personne n'a pas écrits est remplacée | Le modèle donnait la réponse dans 2 avis sur 6, malgré la consigne |
| Un visuel proposé est refusé s'il ne montre rien : automate à déterminiser déjà déterministe, suite de pages où FIFO et LRU font pareil | Deux visuels sur cinq étaient dans ce cas |
| Un exercice inventé ne pose qu'une question, dont la réponse est un résultat, et porte un avertissement | Mesuré avec la 1.0.0 : 1 exercice juste sur 5 malgré le contrôle de plus. Les questions ouvertes et mal posées en sont la cause principale |
| Dans un avis, seule la valeur dévoilée est cachée, pas toute la remarque. Un point juste qui en contient une est retiré | Remplacer la remarque entière en rendait un tiers inutile |

## Version 1.1 : exercices calculés

| Choix | Raison |
|---|---|
| Des exercices tirés au hasard et corrigés par un calcul, à côté de ceux que l'IA invente | Mesuré : au mieux 5 exercices inventés sur 11 entièrement justes. Changer les consignes du modèle ne suffit pas |
| L'interface calcule la correction avec le code des visuels, puis l'envoie au serveur | Une seule version de chaque algorithme. Le serveur garde l'origine « calculé », mais ne refait pas le calcul |
| Un tirage est refusé s'il n'apprend rien, par exemple si la largeur et la profondeur donnent le même ordre | Une mauvaise méthode donnerait la bonne réponse |
| Les tests relisent chaque correction et la refont autrement : Bellman-Ford pour Dijkstra, Prim pour Kruskal, tous les choix possibles pour le remplacement optimal, tous les mots jusqu'à 6 lettres pour les automates | Une erreur dans un calcul ne peut pas se confirmer elle-même |
| L'énoncé donne les règles d'égalité et d'ordre | Les cours n'ont pas tous la même convention, et une seule réponse doit être juste |
| Changer l'énoncé ou la correction d'un exercice calculé en fait une correction de la personne | Le calcul ne vaut que pour l'énoncé de départ |
| La personne choisit le type d'exercice. StudyHub ne le devine pas d'après le cours | Aucune matière n'est connue du code |

## Version 1.2 : ranger de nouveaux cours

| Choix | Raison |
|---|---|
| L'IA propose, la personne corrige et valide. Rien n'est créé avant | Un modèle local se trompe parfois de cours, et déplacer des documents après coup est pénible |
| Les fichiers restent dans la page. Le serveur en lit le début sans rien garder | Aucun fichier abandonné sur le disque si la personne change d'avis |
| L'interface crée la matière, le chapitre et le cours avec les adresses habituelles, après les avoir cherchés | Aucune règle en double. Recommencer après un échec ne crée pas de doublon |
| Un fichier à la fois, les leçons avant les TD, avec les propositions précédentes sous les yeux du modèle | Un TD retrouve le cours proposé juste avant, et la demande tient dans la mémoire du modèle |
| Deux questions par fichier : la matière, puis le cours dans une liste numérotée | Mesuré : avec une seule question, le modèle inventait un titre pour 20 fichiers sur 40 alors que le cours existait |
| Une question de plus quand la discipline nommée par le modèle n'est pas dans la liste, sauf si elle partage un mot de fond avec la matière choisie | Mesuré : sans cette question, une nouvelle matière finit presque toujours dans une voisine. Sans l'exception, 16 fichiers sur 80 créaient une matière qui existait sous un autre nom |
| La personne peut écrire la matière avant de déposer les fichiers | Elle la connaît souvent, et c'est plus sûr que le modèle |
| Un titre comme « TD 1 », ou le nom de la matière, est effacé : la personne le complète | Ce n'est pas un sujet, et il réunirait des feuilles sans rapport |
| Un nom proposé qui existe déjà est repris tel quel, malgré un accent ou une majuscule | Évite « Réseaux » et « reseaux » côte à côte |
| Le type vient du modèle, et du nom du fichier seulement sans IA | Mesuré sur 128 fichiers : 118 bons types pour le modèle seul, 114 quand le nom l'emportait |
| Modèle local seulement | Le cours n'existe pas encore : aucun accord d'envoi n'a pu être donné |

## Version 1.3 : diaporama

| Choix | Raison |
|---|---|
| Le diaporama est dans le lecteur, pour les PDF et les documents convertis en PDF (DOCX, PPTX) | Un texte ou un fichier Markdown n'a pas de pages |
| Il réutilise le PDF déjà ouvert, avec les pages voisines dessinées d'avance | Changer de page est immédiat, sans tout garder en mémoire |
| react-pdf ouvre les pages sans Suspense | Par défaut, chaque nouvelle page cachait tout le lecteur pendant 0,3 s, et les clics étaient perdus |
| La page précédente reste affichée tant que la nouvelle n'est pas dessinée | Une page lourde laissait un écran blanc quand on avançait vite |
| Le texte ne se sélectionne pas dans le diaporama | Deux clics rapides sélectionnaient un mot au lieu d'avancer |
| Sans plein écran (refusé ou absent), il remplit la fenêtre | Certains navigateurs de téléphone ne le permettent pas |
| La page atteinte est retenue comme dans la lecture normale | Le document se rouvre au bon endroit |

## Version 1.3.2 : onglet resté ouvert pendant une mise à jour

| Choix | Raison |
|---|---|
| Un écran qui ne se charge plus propose de recharger la page, avec le menu toujours visible | Une mise à jour remplace les fichiers de l'interface. Un onglet déjà ouvert demandait un fichier disparu, et affichait une erreur brute |
| Pas de rechargement automatique | Un brouillon en cours de saisie serait perdu, et une vraie panne rechargerait la page sans fin |

## Choix du modèle à l'installation

| Choix | Raison |
|---|---|
| Une question au premier lancement, avant la construction, puis `Modeles.cmd` ou `modeles.sh` | On répond, puis on laisse l'ordinateur travailler. Les lancements suivants ne demandent rien |
| Aucune réponse par défaut, et « aucun modèle » est possible | Plusieurs gigaoctets ne se téléchargent pas sans accord |
| Trois modèles seulement | Mémoire mesurée avec un contexte de 8192 : 3,4 Go pour `qwen3.5:4b`, 6,2 Go pour `qwen3:8b`. Celle de `qwen3:14b` est estimée, et il n'a pas été essayé |
| `qwen3.5:4b` conseillé sous 7,5 Go de mémoire graphique, `qwen3:8b` sinon | Seules les cartes NVIDIA sont reconnues. Pour les autres, la mémoire nécessaire est écrite à côté de chaque modèle |
| Le choix se fait dans le script, pas dans l'application | Ollama est hors de Docker, et StudyHub ne télécharge jamais un modèle tout seul |

## Application Windows

| Choix | Raison |
|---|---|
| L'icône lance un script PowerShell et un navigateur déjà installé, pas `StudyHub.exe` | Choix d'Accyl : Windows bloque ce programme, qui n'est pas signé, et désactiver cette protection exposerait tout le PC |
| C23 et l'API Windows, sans autre bibliothèque que WebView2 | Choix d'Accyl, après une première version en C#. Rien à installer, et un programme d'environ 200 Ko |
| Un module par rôle, avec type incomplet, `X_empty`, `X_dispose` et spécification en commentaire | Les conventions des cours d'algorithmique de L2 : le code se lit comme un TP |
| Compilé avec `-Wall -Wextra -Wconversion -Wpedantic -Wwrite-strings -Werror` | Un avertissement est une erreur |
| Un fil d'exécution pour le démarrage, un pour Ollama, un pour la fenêtre | La fenêtre répond toujours. Seul son fil touche à son contenu, les autres lui envoient des messages |
| Une commande abandonnée est arrêtée avec ses processus enfants | `docker compose` délègue à un autre programme, qui continuerait seul |
| WebView2 plutôt qu'Electron | Electron embarque un navigateur entier, plus de 100 Mo. WebView2 utilise celui de Windows |
| L'application lance Docker, elle ne le remplace pas | Le serveur a besoin de PostgreSQL, de LibreOffice et de Tesseract, déjà réunis dans les conteneurs |
| Ollama démarre à côté, sans bloquer | L'IA est facultative, et son démarrage prend parfois plus d'une minute |
| Les images ne sont reconstruites que si les sources ont changé | Le démarrage est plus rapide, et marche sans internet |
| Une question à la fermeture | Arrêter libère la mémoire, laisser tourner garde un import en cours. Seule la personne sait ce qu'elle préfère |
| Docker Desktop n'est arrêté que si l'application l'a ouvert, et si aucun autre conteneur ne tourne | Il peut servir à un autre projet |
| Le programme n'est pas signé | Un certificat est payant. Windows peut donc afficher un avertissement au premier lancement |

## Version 1.3.3 : code absent des questions de QCM

| Choix | Raison |
|---|---|
| Le modèle recopie le code ou les données dans un champ à part, ajouté à l'énoncé entre deux lignes ``` | Rien ne lui demandait ce code : « Dans le code suivant » s'enregistrait seul. Dans l'énoncé, il suit la question partout, sans changer la base ni les sauvegardes |
| Une question qui annonce un code, un tableau ou une figure sans l'écrire est refusée par une règle, avant la vérification | La vérification relit les pages : elle voyait le code que la personne ne voit pas, et trouvait donc la réponse |
| Le code est affiché tel quel, jamais exécuté | Même règle que pour tout texte d'un modèle |

## Version 1.4.0 : préparer les QCM de plusieurs cours

| Choix | Raison |
|---|---|
| La file est dans la base (`quiz_preparation`), et un seul fil la suit | Une nuit entière doit survivre à un redémarrage. Un seul modèle tient sur la carte graphique |
| Le cours interrompu par un redémarrage est relu depuis le début | Ses questions déjà vérifiées restent, et le modèle les reçoit pour ne pas les répéter. Reprendre à une page près demanderait de retenir le découpage |
| Un cours en échec est essayé trois fois, puis sauté | Personne ne regarde : un seul cours ne doit pas perdre la nuit |
| Ollama arrêté fait attendre la file, sans compter d'essai | Tous les cours échoueraient l'un après l'autre en quelques secondes |
| Les cours qui ont déjà des questions ne sont pas cochés | Le premier besoin est de couvrir toute la matière |
| Documents de cours validés seulement, ou à défaut tous les documents validés | Même choix que la fenêtre d'un seul cours |
| La file n'est pas dans les sauvegardes | Restaurer une sauvegarde ne doit pas lancer des heures de calcul |
| Un code annoncé doit suivre l'annonce, un bout de code ailleurs dans la phrase ne suffit pas | Mesuré avec qwen3:8b sur la 1.3.3 : 2 questions sur 9 parlaient encore d'un code absent sans être refusées |

## Application Android

| Choix | Raison |
|---|---|
| Aucun serveur sur le téléphone ni sur Internet : un moteur en TypeScript répond à la place de l'API | Les cours doivent s'ouvrir sans réseau et ordinateur éteint. Rien ne devient accessible à d'autres |
| Même interface React, avec quelques conditions `phone` | Une seconde interface en Kotlin demanderait de tout écrire et corriger deux fois |
| Les cours arrivent par la sauvegarde ZIP existante | Son format est déjà testé, et l'ordinateur n'a rien à changer. Il sert toujours quand le partage de connexion n'est pas possible |
| Les changements du téléphone sont gardés à part de la copie | Une nouvelle copie remplace la précédente sans rien perdre |
| La date de révision d'une carte est recalculée depuis toutes ses révisions | Celles des deux appareils s'additionnent, sans conflit |
| L'ordinateur retient le dernier changement reçu de chaque téléphone (`V15`) | Le même fichier peut être importé deux fois. Les dates ne suffiraient pas : deux horloges ne sont jamais d'accord |
| Un texte changé des deux côtés est gardé deux fois | Choisir à la place de la personne pourrait effacer le bon |
| Pas d'IA | Choix de la personne le 29 décembre 2026 : tout doit marcher hors ligne |
| Java et une WebView, sans bibliothèque | Quelques classes suffisent. L'application pèse 3 Mo |
| Sauvegarde Android désactivée | Les cours ne partent pas chez Google |

## Version 1.6.0 : synchronisation par le partage de connexion

| Choix | Raison |
|---|---|
| Seulement par le partage de connexion du téléphone | Choix de la personne le 30 décembre 2026 |
| L'ordinateur appelle le téléphone, jamais l'inverse | Rien n'est ouvert sur l'ordinateur : ni port, ni règle de pare-feu, sur aucun réseau |
| Il n'appelle que si le nom du réseau est celui de l'association | Sur le Wi-Fi de la maison ou de l'université, il ne cherche personne |
| `scripts/reseau.ps1` note la passerelle et le nom du réseau dans un fichier | Un conteneur ne voit pas les réseaux de Windows. Sur un partage, la passerelle est le téléphone : aucune recherche à faire |
| Un code de 16 caractères tapé une fois, et un certificat retenu par le téléphone | Aucune autorité ne connaît ces deux appareils. Chacun signe avec le code le certificat qu'il voit : un intermédiaire serait démasqué. 80 bits ne se devinent pas |
| L'ordinateur présente le certificat, alors qu'il a ouvert la connexion | Java crée un certificat avec `keytool`, livré avec lui. Android demanderait une bibliothèque |
| Des messages courts sur TLS, sans HTTP | Un échange a quatre étapes. Un serveur HTTP sur le téléphone ouvrirait bien plus |
| Le téléphone envoie tous ses changements à chaque fois | L'ordinateur sait déjà lesquels il a reçus. Une sauvegarde restaurée retrouve ainsi ce qu'il lui manque |
| Seuls les documents absents du téléphone sont envoyés, et rien si une empreinte des données n'a pas changé | Un échange courant dure une seconde |
| La page du téléphone se recharge seule sur les pages de liste, et prévient ailleurs | Une réponse ou une note en cours n'est pas interrompue |
| L'association n'est pas dans les sauvegardes | Une sauvegarde copiée ailleurs ne doit pas donner accès au téléphone |

## Version 1.6.1 : partage introuvable sur un vrai téléphone

La 1.6.0 cherchait une carte réseau qui n'appartient à aucune connexion d'Android. Les Android récents rangent leur propre partage parmi ces connexions (`NET_CAPABILITY_LOCAL_NETWORK`), selon les appareils : la carte était donc écartée. `Hotspot` lit maintenant l'annonce `TETHER_STATE_CHANGED`, qui nomme les cartes du partage. Elle n'est pas dans la documentation publique : l'ancienne recherche reste en secours, sans écarter le réseau local.

## Version 1.6.2 : revenir du cours au QCM

| Choix | Raison |
|---|---|
| La question affichée est dans l'adresse (`/qcm/{id}?question=6`) | Sans elle, la flèche « en arrière » menait à la première question sans réponse, pas à celle quittée |
| Le lecteur reçoit l'adresse du QCM par l'état de navigation | Ouvert depuis le cours, il n'affiche pas ce bouton |
| Seule l'interface change, sans nouveau numéro dans `pom.xml` ni `package.json` | Installée sans redémarrer le serveur |

## Version 1.7.0 : notifications

| Choix | Raison |
|---|---|
| Une seule notification par sujet, la nouvelle remplace la précédente | Vingt documents importés ou une synchronisation toutes les cinq minutes rempliraient la liste |
| Une synchronisation qui n'apporte rien change l'heure, sans se signaler | L'heure reste juste, et la cloche ne s'allume que pour du nouveau |
| Une préparation de plusieurs cours donne un seul bilan, à la fin | Personne n'a besoin d'une annonce par cours pendant la nuit |
| Un travail arrêté par la personne n'est pas annoncé, une réponse de l'assistant seulement si sa page est fermée | Elle le sait déjà |
| L'interface demande la liste toutes les 10 secondes | Un seul utilisateur, sur le même ordinateur : une connexion ouverte en permanence n'apporterait rien |
| Pas dans les sauvegardes, effacées après 30 jours | Elles parlent de ce qui s'est passé sur cet ordinateur |
| Pas de cloche sur le téléphone | Rien ne s'y fait en arrière-plan. Son état de synchronisation est déjà dans ses réglages |

## Version 1.8.0 : reprendre un QCM ou un exercice

| Choix | Raison |
|---|---|
| Un QCM et un exercice au plus, le dernier ouvert de chaque sorte | Une liste de tout ce qui n'est pas fini encombrerait toutes les pages. Elle existe déjà dans chaque cours |
| Gardé dans le navigateur (`localStorage`), effacé à la déconnexion | Aucune donnée nouvelle sur le serveur, et un rechargement ne perd rien |
| Un choix coché sans être validé est gardé aussi | Aller poser une question à l'assistant ne doit rien faire recommencer |
| Le texte d'un exercice est recopié dans les données déjà lues dès son envoi | En revenant vite, la page montrait l'ancien texte, et la frappe suivante l'enregistrait par-dessus le nouveau |
