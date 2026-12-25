# Interface et performances

## Thème

```css
/* fichier: frontend/src/app/theme.css */
@import "tailwindcss";

@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));

:root {
  --surface: oklch(99% 0.003 250);
  --surface-raised: oklch(100% 0 0);
  --ink: oklch(24% 0.02 260);
  --ink-muted: oklch(48% 0.02 260);
  --line: oklch(90% 0.01 260);
  --accent: oklch(50% 0.15 265);
  --scrim: oklch(20% 0.02 260 / 50%);
  color-scheme: light;
}

[data-theme="dark"] {
  --surface: oklch(19% 0.012 260);
  --surface-raised: oklch(23% 0.014 260);
  --ink: oklch(94% 0.008 260);
  --ink-muted: oklch(72% 0.015 260);
  --line: oklch(32% 0.015 260);
  --accent: oklch(76% 0.11 265);
  --scrim: oklch(5% 0.01 260 / 65%);
  color-scheme: dark;
}

@theme inline {
  --color-surface: var(--surface);
  --color-surface-raised: var(--surface-raised);
  --color-ink: var(--ink);
  --color-ink-muted: var(--ink-muted);
  --color-line: var(--line);
  --color-accent: var(--accent);
  --color-scrim: var(--scrim);
}
```

On écrit ensuite `bg-surface text-ink border-line`, et `backdrop:bg-scrim` pour le voile d'une boîte de dialogue, sans `dark:` partout. `bg-black/50` et `text-white` sont aussi des couleurs en dur. Les teintes sont un point de départ : `frontend-design` fixe l'identité, et le contraste de chaque couple se vérifie dans les deux thèmes.

La couleur d'une matière est choisie par l'utilisateur. Elle sert de repère (pastille, bordure), jamais de fond sous du texte, sinon le contraste n'est plus garanti. Elle n'est jamais la seule information.

## Composants

- Un bouton est un `<button type="button">`, un lien est un `<Link>`. Une `div` cliquable n'a ni clavier ni rôle.
- Une boîte de dialogue utilise `<dialog>` et `showModal()` : focus piégé et touche Échap sont fournis par le navigateur.
- Réordonner par glisser-déposer a toujours une alternative « monter / descendre ».
- Une suppression annonce ce qui part avec elle : « 4 cours et 12 documents ». L'archivage est proposé d'abord.
- Une action longue montre son état réel (`PENDING`, `RUNNING`), pas une barre de progression inventée.

## Chargement différé

```tsx
// fichier: frontend/src/visuals/VisualRenderer.tsx
import { lazy, Suspense } from 'react'
import { automatonSchema } from './automaton/schema'

const AutomatonPlayer = lazy(() => import('./automaton/AutomatonPlayer'))

export function VisualRenderer({ config }: { config: unknown }) {
  const result = automatonSchema.safeParse(config)
  if (!result.success) return <p role="alert">Ce visuel ne peut pas être affiché.</p>
  return (
    <Suspense fallback={<p>Chargement du visuel…</p>}>
      <AutomatonPlayer automaton={result.data} />
    </Suspense>
  )
}
```

Avec plusieurs moteurs, `z.discriminatedUnion('kind', [...])` choisit le composant.

```tsx
// fichier: frontend/src/visuals/automaton/AutomatonPlayer.tsx
import { useState } from 'react'
import { runAutomaton } from './run'
import type { Automaton } from './schema'

export default function AutomatonPlayer({ automaton }: { automaton: Automaton }) {
  const [word, setWord] = useState('')
  const [index, setIndex] = useState(0)
  const [prediction, setPrediction] = useState<boolean | null>(null)
  const { steps, accepted } = runAutomaton(automaton, word)
  const step = steps[index] ?? steps[0]!
  const finished = index === steps.length - 1

  function changeWord(value: string) {
    setWord(value)
    setIndex(0)
    setPrediction(null)
  }

  return (
    <section aria-label={automaton.question}>
      <h3>{automaton.question}</h3>
      <label>
        Mot à lire <input value={word} maxLength={50} onChange={(event) => changeWord(event.target.value)} />
      </label>
      <fieldset>
        <legend>Avant de lancer : ce mot sera-t-il accepté ?</legend>
        <button type="button" aria-pressed={prediction === true} onClick={() => setPrediction(true)}>
          Accepté
        </button>
        <button type="button" aria-pressed={prediction === false} onClick={() => setPrediction(false)}>
          Rejeté
        </button>
      </fieldset>
      <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>
        Étape précédente
      </button>
      <button type="button" disabled={prediction === null || finished} onClick={() => setIndex(index + 1)}>
        Étape suivante
      </button>
      <p aria-live="polite">{step.explanation}</p>
      {finished && prediction !== null && (
        <p role="status">
          Mot {accepted ? 'accepté' : 'rejeté'}. {prediction === accepted ? 'Bonne prédiction.' : 'Ta prédiction était différente : reprends les étapes.'}
        </p>
      )}
    </section>
  )
}
```

Le dessin React Flow s'ajoute autour de cette logique, avec l'état courant mis en évidence. Le composant n'a aucun `useEffect` : tout se déduit du mot et de l'indice.

## Mesurer avant d'optimiser

1. Reproduis avec le Profiler de React DevTools, sur une compilation de production.
2. Cherche dans l'ordre : trop de données affichées, état placé trop haut, fichier d'entrée trop gros, calcul coûteux.
3. N'ajoute `memo` ou `useMemo` que sur un coût mesuré.

- Liste de plus de 200 lignes : pagination ou virtualisation.
- Réponse en streaming : garde le texte en cours dans le composant de la réponse, pas dans la page, sinon tout l'historique est rendu à chaque jeton.
- React Flow : `nodeTypes` défini hors du composant, sinon chaque rendu recrée tous les nœuds.
