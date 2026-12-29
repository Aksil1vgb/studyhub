# L'application Android

StudyHub sur le téléphone, sans réseau et ordinateur éteint. Elle contient l'interface et un petit moteur qui remplace le serveur. Les cours viennent d'une sauvegarde faite sur l'ordinateur. Pas d'IA : les QCM, les cartes et les synthèses se préparent sur l'ordinateur.

## S'en servir

1. Sur l'ordinateur : Paramètres, « Télécharger une sauvegarde ».
2. Copier le ZIP et `StudyHub-….apk` sur le téléphone, par exemple avec un câble USB.
3. Sur le téléphone, ouvrir l'APK depuis l'application de fichiers. Android demande d'autoriser cette application à installer des programmes, et peut proposer une analyse.
4. Ouvrir StudyHub, puis choisir la sauvegarde.

Pour avoir de nouveaux QCM : nouvelle sauvegarde, puis Réglages, « Mettre à jour mes cours ». Les réponses, les révisions et les notes du téléphone restent. Si une note a changé des deux côtés, les deux textes sont gardés.

Le ZIP contient tous les cours : supprime-le du téléphone après la copie si tu veux gagner de la place.

### Rapporter sa progression sur l'ordinateur

1. Sur le téléphone : Paramètres, « Enregistrer ma progression ». Choisir un dossier, par exemple Téléchargements.
2. Copier `studyhub-telephone-….json` sur l'ordinateur, par exemple avec le câble USB.
3. Sur l'ordinateur : Paramètres, « Ajouter la progression du téléphone ».
4. Pour avoir les mêmes données des deux côtés : nouvelle sauvegarde, puis « Mettre à jour mes cours » sur le téléphone.

L'import ajoute, il ne remplace pas. Importer deux fois le même fichier ne change rien.

| Fait des deux côtés | Résultat |
|---|---|
| Révisions d'une même carte | Toutes gardées, dans l'ordre où elles ont eu lieu. La prochaine date est recalculée |
| Temps d'étude | Additionné |
| Même note modifiée | Deux notes, l'une marquée « (téléphone) » |
| Même exercice en cours | Les deux réponses dans le même essai, l'une après l'autre |
| Même exercice fini deux fois | Deux essais |
| Même série de QCM finie, ou même examen fini | Le résultat de l'ordinateur reste |
| Un examen en cours sur chacun | Import refusé en entier, jusqu'à la fin de l'un des deux |
| Carte, cours ou exercice supprimé sur l'ordinateur | Laissé de côté et compté |

Le fichier contient les notes et les réponses en clair : ne l'envoie qu'à toi-même.

### Limites

- Désinstaller l'application efface ce qui n'a pas été rapporté.
- Un examen fini sur l'ordinateur puis supprimé sur le téléphone revient à la copie suivante : le supprimer sur l'ordinateur.
- Un DOCX ou un PPTX s'affiche en texte seul : sa version PDF reste sur l'ordinateur.
- Il faut Android 8 ou plus, et un moteur web (Android System WebView) à jour, version 119 au moins.

## Comment elle marche

```
page React ──> frontend/src/phone/server.ts ──> cours copiés (lecture seule)
                                          └───> changements du téléphone (SQLite)
```

| Partie | Rôle |
|---|---|
| `frontend/.env.phone` | Construit l'interface en mode téléphone : `phone` vaut vrai dans `lib/phone.ts`, qui cache ce qui demande l'ordinateur |
| `frontend/src/phone/server.ts` | Répond aux mêmes adresses que l'API du serveur, avec les mêmes réponses |
| `frontend/src/phone/store.ts` | Réunit les cours copiés et les changements du téléphone, et règle les conflits |
| `android/…/CourseCopy.java` | Lit la sauvegarde, vérifie les empreintes SHA-256, puis remplace la copie précédente d'un coup |
| `android/…/Site.java` | Donne à la page l'interface et les cours. Rien ne vient du réseau |
| `android/…/Changes.java` | Garde les changements dans SQLite, tous ou aucun |
| `android/…/MainActivity.java` | L'écran : une WebView, c'est-à-dire un navigateur sans barre d'adresse, placé dans une application |

### Le retour vers l'ordinateur

Chaque changement du téléphone a un numéro qui augmente et ne sert qu'une fois, et chaque installation un nom tiré au sort. L'ordinateur retient le dernier numéro reçu de chaque téléphone (`phone_import`) et ne lit que la suite. Cette table fait partie des sauvegardes : à la copie suivante, le téléphone voit ce qui est arrivé et ne le rejoue plus (`frontend/src/phone/received.ts`). Il ne l'efface pas : si une ancienne sauvegarde est choisie par erreur, tout sert encore.

Les règles de réunion sont dans `PhoneImporter` et `ReviewMerger`, côté serveur.

L'application ne demande aucune permission, pas même Internet : Android refuserait toute connexion.

Si une règle de calcul du serveur change (répétition espacée, statuts, notes d'examen), change aussi `frontend/src/phone/`. Le test ci-dessous le signale une fois les réponses notées à nouveau.

## Construire

Il faut `aapt`, `zipalign`, `apksigner` et `dalvik-exchange` (paquets Ubuntu `aapt zipalign apksigner dalvik-exchange`), Java 21 et Node 22. `ANDROID_JAR` contient les classes d'Android : `org.robolectric:android-all:14-robolectric-10818077`, sur Maven Central.

```bash
ANDROID_JAR=… KEYSTORE=… KEYSTORE_PASS=… BACKUP=sauvegarde-essai.zip android/construire.sh
```

La clé de signature ne va jamais dans Git. Android n'accepte une mise à jour que si elle est signée avec la même clé : la perdre oblige à désinstaller, donc à perdre le travail du téléphone. `BUILD=1`, puis `2`, permet de livrer deux fois la même version.

## Vérifier

- `PhoneProgressTest` dans `backend/` : chaque règle de réunion.
- `e2e/telephone/aller-retour.mjs` : travail au hasard des deux côtés, plusieurs retours et copies, puis comparaison complète. Rien ne doit manquer ni compter double. Le premier argument change le hasard.
- `npm test` dans `frontend/` : `phone/server.test.ts` compare les réponses du téléphone à celles d'un vrai serveur, notées par `e2e/telephone/reference.mjs`.
- `construire.sh` avec `BACKUP` : lecture d'une bonne sauvegarde, et refus de dix mauvaises.
- `e2e/telephone/parcours.mjs` : tous les écrans à la taille d'un téléphone, sans débordement, erreur, défaut d'accessibilité ni demande vers Internet. Lancer d'abord `java -cp android/build/test:android/build/classes:$ANDROID_JAR fr.studyhub.telephone.Serve frontend/dist-phone sauvegarde.zip dossier-vide 8111`.
