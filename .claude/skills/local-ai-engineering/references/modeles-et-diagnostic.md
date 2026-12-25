# Modèles, mémoire et diagnostic

Relevé sur ollama.com et api-docs.deepseek.com en décembre 2026. Les catalogues bougent vite : vérifie avec `ollama show <modèle>` et la page officielle avant de changer une route.

## Candidats pour 8 Go de VRAM

La taille sur disque n'est qu'un plancher : ajoute le contexte, qui grandit avec `num_ctx`, et ce que Windows occupe déjà.

| Modèle | Taille | Rôle |
|---|---|---|
| `qwen3:8b` | 5,2 Go | candidat principal, contexte de 8192 |
| `qwen3.5:4b` | 3,3 à 4,0 Go | plus rapide, plus de contexte, lit les images |
| `qwen3.5:9b` | 6,6 à 7,6 Go | déborde probablement sur la RAM |
| `deepseek-r1:8b` | 5,2 Go | raisonnement, si les mesures le justifient |
| `qwen3-embedding:0.6b` | 639 Mo | embeddings, sur le processeur |

- `deepseek-r1:8b` est un modèle distillé, pas le grand DeepSeek. Alterner avec Qwen décharge et recharge plusieurs gigaoctets : ne l'active que pour un gain mesuré.
- Les tags Ollama finissant par `cloud` s'exécutent à distance et violent le mode LOCAL. `OLLAMA_NO_CLOUD=1` les désactive.
- Chez DeepSeek, les noms actuels sont `deepseek-flash` et `deepseek-v4-pro`. `deepseek-v4-flash` est retiré et redirigé.

## Mesurer avant de décider

Même jeu de questions pour chaque modèle, sur la machine cible, premier appel exclu :

1. vitesse : `ollama run <modèle> --verbose` affiche `eval rate` ;
2. mémoire : `ollama ps`, qui doit rester à `100% GPU` ;
3. JSON : part des sorties qui passent la validation métier ;
4. français et exactitude : jeu d'évaluation de `quality-assurance`.

Le modèle retenu est le plus petit qui atteint les seuils, pas le mieux noté sur un classement public.

## Installer

```bash
ollama pull qwen3:8b
ollama pull qwen3-embedding:0.6b
```

`pull-model-strategy` reste à `never` : un démarrage de l'application ne doit pas télécharger plusieurs gigaoctets.

Variables Windows : `OLLAMA_NUM_PARALLEL=1`, `OLLAMA_NO_CLOUD=1`. Relance Ollama après un changement.

Le backend dans Docker joint Ollama par `OLLAMA_BASE_URL=http://host.docker.internal:11434`. Ollama n'a pas d'authentification : garde l'écoute par défaut sur `127.0.0.1`, et vérifie l'accès depuis le conteneur avec `curl http://host.docker.internal:11434/api/version`. N'écoute sur `0.0.0.0` qu'en dernier recours, avec une règle de pare-feu.

## Diagnostic

| Symptôme | Vérifier | Correction |
|---|---|---|
| Réponse qui ignore une partie du cours | `ollama ps`, colonne `CONTEXT` | augmenter `context-tokens` ou réduire le contexte RAG |
| Très lent | `ollama ps`, colonne `PROCESSOR` : une part CPU signifie que le modèle déborde du GPU | modèle ou contexte plus petit |
| Lent seulement au premier appel | chargement, le modèle est déchargé après 5 minutes | `keep_alive` plus long |
| JSON coupé | `done_reason` vaut `length` | augmenter `max-output-tokens` ou demander moins d'éléments |
| Réponse vide avec thinking | la pensée a consommé `num_predict` | couper le thinking ou augmenter la sortie |
| `503` | file d'Ollama pleine | réduire `local-concurrency`, qui doit rester égal à `OLLAMA_NUM_PARALLEL` |
| JSON valide mais faux | le schéma ne garantit que la forme | validation métier, puis meilleur prompt ou modèle |

## Délais

Une génération locale peut durer des minutes. Mesure d'abord sur la machine cible, puis fixe le délai de lecture HTTP au-dessus du cas lent observé. Aucun nouvel essai automatique sur une génération longue : il double l'attente et la charge.
