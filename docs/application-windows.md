# L'application Windows

`application\StudyHub.exe` ouvre StudyHub en un clic. Elle ne contient pas StudyHub : elle démarre ce dont il a besoin, puis l'affiche.

## Ce qui se passe après le clic

1. **Une seule fenêtre.** Un *mutex* nommé, un verrou partagé entre programmes, indique si l'application est déjà ouverte. Si oui, le second clic ramène sa fenêtre.
2. **Docker Desktop.** `docker version` interroge le moteur. S'il ne répond pas, l'application lance `docker desktop start`, puis redemande toutes les deux secondes, pendant cinq minutes au plus.
3. **Ollama, en même temps.** Une requête sur le port 11434 dit s'il tourne. Sinon, l'application le démarre sans ouvrir sa fenêtre. S'il manque, StudyHub s'ouvre sans IA locale.
4. **Les conteneurs.** `docker compose up -d --wait` démarre la base, puis le serveur, puis l'interface, chacun attendant que le précédent soit en bonne santé. Les images ne sont reconstruites que si les fichiers de `backend/` ou `frontend/` ont changé.
5. **L'affichage.** Quand la page répond, WebView2 l'affiche dans la fenêtre.

À la fermeture, « Tout arrêter » lance `docker compose stop`. Les données restent dans les volumes Docker.

## Le code

| Fichier de `windows/` | Rôle |
|---|---|
| `Program.cs` | Point d'entrée, instance unique, recherche du dossier de StudyHub |
| `Launcher.cs` | Les étapes du démarrage et de l'arrêt. Ne connaît pas la fenêtre : il la prévient par des événements |
| `Commands.cs` | Lancement d'un programme avec un délai, requêtes locales |
| `MainWindow.cs` | La fenêtre, l'avancement, les erreurs, la fermeture |
| `Browser.cs` | WebView2. Les liens extérieurs s'ouvrent dans le navigateur habituel |
| `Shortcuts.cs` | L'icône du bureau et du menu Démarrer, posée au premier lancement |

Le journal du dernier démarrage est dans `%LOCALAPPDATA%\StudyHub\demarrage.log`.

## La construire

Avec le SDK .NET 8 ou plus récent, sous Windows ou Linux :

```
dotnet build windows -c Release -o application
```
