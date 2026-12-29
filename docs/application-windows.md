# L'icône et l'application Windows

## L'icône, utilisée aujourd'hui

`Icone.cmd` pose une icône StudyHub sur le bureau et dans le menu Démarrer. Elle lance `scripts/ouvrir.ps1`, qui n'a besoin d'aucun programme non signé :

1. Il s'efface si un démarrage est déjà en cours.
2. Il démarre Ollama s'il est installé et arrêté, sans l'attendre.
3. Il démarre Docker Desktop si besoin, et attend sa réponse cinq minutes au plus.
4. Il lance `docker compose up -d --wait`, avec `--build` seulement si une empreinte SHA-256 de `backend/` et `frontend/` a changé.
5. Il ouvre StudyHub dans une fenêtre sans onglets (option `--app`), avec Edge, Brave ou Chrome, le premier trouvé. Sinon, dans le navigateur habituel.

Fermer la fenêtre n'arrête rien : `Arreter.cmd` arrête StudyHub.

## Le programme en C

Le même démarrage, écrit en C avec sa propre fenêtre. Windows le bloque sur les PC où le contrôle intelligent des applications est actif (voir plus bas).

`application\StudyHub.exe` ouvre StudyHub en un clic. Elle ne contient pas StudyHub : elle démarre ce dont il a besoin, puis l'affiche.

### Ce qui se passe après le clic

1. **Une seule fenêtre.** Un *mutex* nommé, un verrou partagé entre programmes, indique si l'application est déjà ouverte. Si oui, le second clic ramène sa fenêtre.
2. **Docker Desktop.** `docker version` interroge le moteur. S'il ne répond pas, l'application lance `docker desktop start`, puis redemande toutes les deux secondes, pendant cinq minutes au plus.
3. **Ollama, en même temps.** Une requête sur le port 11434 dit s'il tourne. Sinon, l'application le démarre sans ouvrir sa fenêtre. S'il manque, StudyHub s'ouvre sans IA locale.
4. **Les conteneurs.** `docker compose up -d --wait` démarre la base, puis le serveur, puis l'interface, chacun attendant que le précédent soit en bonne santé. Les images ne sont reconstruites que si les fichiers de `backend/` ou `frontend/` ont changé.
5. **L'affichage.** Quand la page répond, WebView2 l'affiche dans la fenêtre.

À la fermeture, « Tout arrêter » lance `docker compose stop`. Les données restent dans les volumes Docker.

### Le code

Écrit en C23, avec les conventions des cours d'algorithmique de L2 : un dossier par module, l'interface dans le `.h` avec la spécification de chaque fonction, l'implantation dans le `.c`, des types incomplets créés par `X_empty` et libérés par `X_dispose`, et `goto dispose` pour libérer les ressources à un seul endroit.

| Module de `windows/` | Rôle |
|---|---|
| `main` | Point d'entrée, instance unique |
| `launcher` | Les étapes du démarrage et de l'arrêt. Ne connaît pas la fenêtre : il la prévient par des pointeurs de fonctions |
| `window` | La fenêtre, l'avancement, les erreurs, la fermeture |
| `webview` | Affiche StudyHub avec WebView2, une bibliothèque COM. Les liens extérieurs s'ouvrent dans le navigateur habituel |
| `cmd` | Lance une commande, lit ses sorties dans un tube, l'abandonne après un délai |
| `http` | Demande si une adresse de l'ordinateur répond |
| `project` | Trouve le dossier de StudyHub, lit son port, calcule l'empreinte des sources (hachage FNV-1a) |
| `shortcut` | L'icône du bureau et du menu Démarrer, posée au premier lancement |
| `wstr` | Chaines de caractères larges, celles de Windows |

Le journal du dernier démarrage est dans `%LOCALAPPDATA%\StudyHub\demarrage.log`.

### Limite connue : le contrôle intelligent des applications

Windows 11 peut bloquer `StudyHub.exe` avec le message « Une stratégie de contrôle d'application a bloqué ce fichier ». Le programme n'est pas signé, et le contrôle intelligent des applications refuse les programmes inconnus sans signature reconnue. Windows ne propose pas d'exception pour un seul programme. L'icône et `Demarrer.cmd` ne sont pas concernés.

### La construire

Avec MinGW-w64 (gcc 13 ou plus récent), `make`, `curl` et `unzip`. Le premier appel télécharge WebView2 depuis le dépôt de Microsoft.

```
cd windows
make                            # sous Linux
make CC=gcc WINDRES=windres     # sous Windows, avec MSYS2
```
