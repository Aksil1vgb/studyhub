---
name: react-typescript-expert
description: Interface de StudyHub en React 19, TypeScript, Vite, Tailwind CSS 4, React Router et TanStack Query. À utiliser pour tout travail dans frontend/ - page, composant, formulaire, appel d'API, état, streaming de l'assistant, thème sombre, accessibilité, lenteur ou erreur de rendu - même si la demande dit seulement « ajoute un bouton », « la page rame » ou « affiche les cours ». Fait autorité sur react-best-practices quand celui-ci parle de Next.js. Ne couvre ni la direction visuelle (frontend-design) ni le choix pédagogique d'un schéma (interactive-learning-design).
---

# Interface React de StudyHub

StudyHub est une application monopage servie par Vite. Il n'y a **pas** de Next.js, de Server Components ni de Server Actions.

## Frontières

Ce skill décide : structure du front, composants, état, appels d'API, performances, accessibilité du code.
- `frontend-design` donne la direction visuelle. Ici, elle devient des variables de thème.
- `react-best-practices` (Vercel) : applique ses règles `rerender-*`, `rendering-*`, `js-*` et `bundle-*`. Ignore les règles `server-*`, `next/dynamic` et SWR : on utilise `React.lazy` et TanStack Query.
- `interactive-learning-design` définit les contrats JSON des visuels et leurs moteurs.

## Décisions du projet

| Sujet | Décision | Raison |
|---|---|---|
| Dossiers | `app/`, `features/<fonction>/`, `visuals/`, `components/`, `lib/` | Ce qui change ensemble reste ensemble |
| Données du serveur | TanStack Query, jamais recopiées dans un `useState` | Une copie devient fausse au premier changement |
| État d'URL | Filtres, onglet et page dans l'adresse | Recharger et partager gardent l'écran |
| État global | Context pour le thème et la session, rien de plus au départ | Peu d'état est vraiment global |
| Types de l'API | Générés depuis OpenAPI | Un champ renommé casse la compilation, pas la page |
| Données non typées | Zod pour `visual.config` et les événements SSE | TypeScript disparaît à l'exécution |
| Style | Variables `@theme` de Tailwind 4, thème par `data-theme` | Une couleur se change à un seul endroit |
| Composants lourds | `React.lazy` pour React Flow, Recharts, react-pdf | Le tableau de bord ne charge pas un lecteur PDF |

Client d'API, requêtes et SSE : `references/donnees-et-sse.md`.
Thème, composants et performances : `references/interface-et-performance.md`.

## Pièges de versions

- React Router 8 exige Node 22.22 et React 19.2.7 au minimum. On importe depuis `react-router`, pas `react-router-dom`.
- `typescript-eslint` 8.77 refuse TypeScript 6.1 et plus. Reste sur la version de `docs/skills.md`.
- `openapi-typescript` 7 déclare TypeScript 5. Ne l'installe pas dans le projet : lance-le isolé, comme décrit dans `references/donnees-et-sse.md`.
- Tailwind 4 se configure en CSS (`@import "tailwindcss"` et `@theme`), avec le plugin `@tailwindcss/vite`. Pas de `tailwind.config.js` ni de directives `@tailwind`.
- React 19 passe `ref` comme une prop normale : `forwardRef` est inutile.

## Créer un écran

1. Place-le dans `features/<fonction>/`. Une fonctionnalité n'importe pas l'intérieur d'une autre.
2. Écris les requêtes dans `queries.ts`, avec une fabrique de clés.
3. Traite les quatre états : chargement, erreur, **vide**, contenu. Un nouvel utilisateur n'a aucune matière : l'écran vide propose l'action suivante.
4. Affiche l'erreur à partir de `code`, jamais à partir du texte du serveur.
5. Vérifie au clavier, en thème sombre et à 360 px de large.
6. Teste selon `quality-assurance`.

## Bonnes et mauvaises pratiques

**État dérivé**

```tsx
// Mauvais : un rendu de trop, et un instant avec une valeur périmée
const [active, setActive] = useState<Subject[]>([])
useEffect(() => setActive(subjects.filter((s) => !s.archived)), [subjects])

// Bon : calculer pendant le rendu
const active = subjects.filter((s) => !s.archived)
```

**Chargement de données**

```tsx
// Mauvais : ni annulation, ni cache, et une réponse lente peut écraser la bonne
useEffect(() => { fetch(`/api/subjects/${id}`).then((r) => r.json()).then(setSubject) }, [id])

// Bon
const { data: subject, error, isPending } = useQuery(subjectQueries.detail(id))
```

**Réinitialiser un formulaire**

```tsx
// Mauvais : useEffect qui recopie course dans l'état
// Bon : une clé, React recrée le composant avec son état initial
<CourseForm key={course.id} course={course} />
```

**Texte d'un modèle ou d'un cours**

```tsx
// Mauvais : un cours importé peut contenir <img onerror=...>
<div dangerouslySetInnerHTML={{ __html: answer }} />

// Bon : rendu Markdown sans HTML brut
<Markdown>{answer}</Markdown>
```

`react-markdown` ignore le HTML par défaut. N'ajoute pas `rehype-raw`.

## Critères vérifiables

- [ ] `npm run typecheck`, `npm run lint` et `npm test` passent, sans nouveau `any`, `@ts-ignore` ni règle désactivée.
- [ ] `grep -rnE "next/|use server|use client" frontend/src` ne renvoie rien.
- [ ] Aucune couleur en dur : `grep -rnE "#[0-9a-fA-F]{6}\b|(bg|text)-\[#" frontend/src --include=*.tsx` ne renvoie rien.
- [ ] Chaque écran a ses quatre états, vérifiés par des tests.
- [ ] Tout s'utilise au clavier, focus visible ; axe ne signale aucune erreur sérieuse.
- [ ] `npm run build` : React Flow, Recharts et react-pdf sont dans des fichiers séparés du fichier d'entrée.
- [ ] Quitter une page pendant une réponse de l'assistant annule la requête.

## Documentation officielle

- [React](https://react.dev/reference/react) et [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)
- [React Router](https://reactrouter.com/), [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview)
- [Vite](https://vite.dev/guide/), [Tailwind CSS](https://tailwindcss.com/docs/theme), [TypeScript](https://www.typescriptlang.org/docs/)
- [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/)
