---
name: interactive-learning-design
description: Conception pédagogique de StudyHub - synthèses, QCM à quatre niveaux, exercices et indices, flashcards, répétition espacée, examens blancs, statut de maîtrise, schémas interactifs et simulations pas à pas. À utiliser dès qu'on crée ou modifie un contenu d'apprentissage, une visualisation (automate, graphe, courbe, ordonnancement, frise), une règle de progression ou un prompt qui génère du contenu pédagogique, même si la demande dit seulement « fais un quiz », « montre comment ça marche » ou « ajoute une animation ». Ne couvre pas le code React général (react-typescript-expert) ni le choix du modèle (local-ai-engineering).
---

# Conception pédagogique et interactive

## Frontières

Ce skill décide : quoi montrer, quoi demander à l'étudiant, quelles données décrivent un contenu, comment juger une réponse.
`react-typescript-expert` écrit les composants, `local-ai-engineering` appelle le modèle, `rag-document-engineering` fournit les passages sources, `quality-assurance` fixe les tests.

## Principes appliqués

1. **Faire récupérer avant de montrer.** Toute correction est précédée d'une tentative. S'entraîner à se rappeler et espacer les révisions sont les deux techniques les mieux notées par la synthèse de Dunlosky et al. (2013) ; relire et surligner sont parmi les moins bien notées.
2. **Une interaction doit changer une prédiction.** Avant chaque étape clé, l'étudiant annonce ce qui va se passer. Un bouton « suivant » seul est un diaporama.
3. **La pertinence avant la quantité.** « Aucun visuel utile » est une réponse valide. Une matière théorique n'est pas transformée de force en simulation.
4. **Aucune matière en dur.** Les moteurs portent sur des structures (graphe d'états, séquence, courbe, file), pas sur des cours. L'utilisateur peut étudier le droit ou la biologie.
5. **La vérité vient du code, pas du modèle.** Le modèle propose des paramètres. Un moteur testé calcule les étapes et la réponse.
6. **Des chiffres honnêtes.** Aucun pourcentage de maîtrise sans les résultats qui l'expliquent.

## Choisir un support

| Ce qu'il faut comprendre | Support | Moteur |
|---|---|---|
| Un système qui change d'état | simulation pas à pas, saisie d'une entrée | `automaton` |
| Un algorithme ou un ordonnancement | simulation, paramètres modifiables | `scheduling`, `graph` |
| L'effet d'un paramètre | courbe avec curseurs | `function-plot` |
| Des relations entre notions | carte de concepts | `concept-map` |
| Une chronologie, un processus | frise ou étapes | `sequence` |
| Un vocabulaire | flashcard, pas de schéma | aucun |
| Une nuance entre deux notions | tableau comparatif et QCM de discrimination | aucun |

Contrat JSON, validation et moteur d'automate complet : `references/contrat-visuel.md`.
QCM, exercices, flashcards, examens et maîtrise : `references/evaluation-et-memoire.md`.

## Créer un visuel

1. Écris la question à laquelle il répond, en une phrase. Sans question, pas de visuel.
2. Choisis un moteur existant. N'en crée un nouveau que si deux cours au moins peuvent s'en servir.
3. Décris les paramètres dans le contrat JSON, avec des bornes.
4. Valide deux fois : la forme (schéma), puis le sens (état initial existant, automate déterministe, poids positifs pour Dijkstra).
5. Calcule les étapes dans une fonction pure, testée sans interface.
6. Ajoute au moins une demande de prédiction et un cas limite.
7. Fournis l'équivalent texte de chaque étape, la commande au clavier et le respect de `prefers-reduced-motion`.

## Bonnes et mauvaises pratiques

**Génération**

```text
Mauvais : « Génère un composant React qui anime un automate », puis exécution du code reçu.
          Faille d'injection, résultat imprévisible, aucune garantie d'exactitude.

Bon : le modèle renvoie {"kind": "automaton", "states": [...], "transitions": [...]}.
      Le serveur valide, un composant existant affiche, le moteur calcule.
```

**Question**

```text
Mauvais : « Qu'est-ce qu'une section critique ? » avec la phrase du cours parmi les choix.
          On teste la reconnaissance d'une phrase.

Bon : « Deux threads exécutent compteur++ mille fois chacun, sans verrou.
      Quelles valeurs finales sont possibles ? »
      Chaque mauvais choix correspond à une erreur identifiée.
```

**Retour**

```text
Mauvais : « Faux. La bonne réponse est B. »
Bon : « Tu as compté la transition vide comme une lettre lue. Le mot ab a deux lettres,
      mais trois transitions sont suivies. Voir page 12. »
```

## Critères vérifiables

- [ ] Tout contenu a une provenance `COURSE`, `AI` ou `EXTERNAL` ; `COURSE` a au moins un document et une page.
- [ ] La correction d'un exercice n'est pas dans la réponse de l'API avant une tentative ou une demande explicite. La masquer dans l'interface ne suffit pas.
- [ ] Pendant un examen, l'API refuse indices et corrections, et le serveur calcule le temps restant.
- [ ] Chaque moteur est une fonction pure avec un cas normal, un cas limite et un cas refusé.
- [ ] Une configuration invalide produite par le modèle est refusée côté serveur.
- [ ] Chaque simulation demande au moins une prédiction.
- [ ] Chaque visuel est utilisable au clavier et décrit en texte.
- [ ] `grep -rniE "dangerouslySetInnerHTML|new Function|eval\(" frontend/src` : aucun résultat non justifié.
- [ ] Le statut de maîtrise s'affiche avec les résultats qui l'expliquent.

## Sources

- [Dunlosky et al., 2013, présentation](https://www.psychologicalscience.org/news/releases/which-study-strategies-make-the-grade.html)
- [FSRS, algorithme de répétition espacée](https://github.com/open-spaced-repetition/fsrs4anki/wiki)
- [React Flow](https://reactflow.dev/learn), [Recharts](https://recharts.org/), [KaTeX](https://katex.org/docs/)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
