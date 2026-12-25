# Tests frontend de référence

## Moteur : fonction pure

```ts
// fichier: frontend/src/visuals/automaton/run.test.ts
import { describe, expect, it } from 'vitest'
import { runAutomaton } from './run'
import { automatonSchema } from './schema'

const endsWithAb = automatonSchema.parse({
  kind: 'automaton',
  version: 1,
  question: 'Quels mots finissent par ab ?',
  alphabet: ['a', 'b'],
  states: [
    { id: 'q0', label: 'q0', accepting: false },
    { id: 'q1', label: 'q1', accepting: false },
    { id: 'q2', label: 'q2', accepting: true },
  ],
  initial: 'q0',
  transitions: [
    { from: 'q0', symbol: 'a', to: 'q1' },
    { from: 'q0', symbol: 'b', to: 'q0' },
    { from: 'q1', symbol: 'a', to: 'q1' },
    { from: 'q1', symbol: 'b', to: 'q2' },
    { from: 'q2', symbol: 'a', to: 'q1' },
    { from: 'q2', symbol: 'b', to: 'q0' },
  ],
})

describe('runAutomaton', () => {
  it.each([
    ['ab', true],
    ['bbab', true],
    ['aba', false],
    ['', false],
  ])('« %s » accepté : %s', (word, accepted) => {
    expect(runAutomaton(endsWithAb, word).accepted).toBe(accepted)
  })

  it('compte une étape de départ puis une par lettre', () => {
    expect(runAutomaton(endsWithAb, 'aab').steps.map((step) => step.state)).toEqual(['q0', 'q1', 'q1', 'q2'])
  })

  it("s'arrête sur un symbole sans transition", () => {
    const run = runAutomaton(endsWithAb, 'acb')
    expect(run.accepted).toBe(false)
    expect(run.steps).toHaveLength(3)
  })
})

describe('automatonSchema', () => {
  it('refuse un automate non déterministe', () => {
    const invalid = { ...endsWithAb, transitions: [...endsWithAb.transitions, { from: 'q0', symbol: 'a', to: 'q2' }] }
    expect(automatonSchema.safeParse(invalid).success).toBe(false)
  })
})
```

## Composant

```tsx
// fichier: frontend/src/visuals/VisualRenderer.test.tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { VisualRenderer } from './VisualRenderer'

const onlyA = {
  kind: 'automaton',
  version: 1,
  question: 'Le mot a est-il accepté ?',
  alphabet: ['a'],
  states: [
    { id: 'q0', label: 'q0', accepting: false },
    { id: 'q1', label: 'q1', accepting: true },
  ],
  initial: 'q0',
  transitions: [{ from: 'q0', symbol: 'a', to: 'q1' }],
}

it('demande une prédiction avant de dérouler les étapes', async () => {
  const user = userEvent.setup()
  render(<VisualRenderer config={onlyA} />)

  await user.type(await screen.findByLabelText(/mot à lire/i), 'a')
  expect(screen.getByRole('button', { name: 'Étape suivante' })).toBeDisabled()

  await user.click(screen.getByRole('button', { name: 'Accepté' }))
  await user.click(screen.getByRole('button', { name: 'Étape suivante' }))
  expect(screen.getByRole('status')).toHaveTextContent('Bonne prédiction')
})

it("n'affiche pas une configuration invalide", () => {
  render(<VisualRenderer config={{ ...onlyA, initial: 'inconnu' }} />)
  expect(screen.getByRole('alert')).toBeInTheDocument()
})
```

## Streaming

Les découpages gênants sont le vrai risque : milieu de ligne, milieu d'un caractère accentué, fin sans `done`. MSW 3 a renommé `onUnhandledRequest` en `onUnhandledFrame`.

```ts
// fichier: frontend/src/features/assistant/streamAnswer.test.ts
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { streamAnswer } from './streamAnswer'

const url = 'http://localhost:3000/api/assistant/answers'
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function reply(text: string, chunkSize: number) {
  const bytes = new TextEncoder().encode(text)
  server.use(
    http.post(url, () => {
      const stream = new ReadableStream({
        start(controller) {
          for (let i = 0; i < bytes.length; i += chunkSize) controller.enqueue(bytes.slice(i, i + chunkSize))
          controller.close()
        },
      })
      return new HttpResponse(stream, { headers: { 'Content-Type': 'text/event-stream' } })
    }),
  )
}

async function collect() {
  let text = ''
  const onSources = vi.fn()
  await streamAnswer(url, {}, new AbortController().signal, { onSources, onToken: (token) => (text += token) })
  return { text, onSources }
}

it.each([1, 7, 1000])('reconstitue le texte avec des blocs de %i octets', async (size) => {
  reply(
    'event:sources\ndata:[]\n\nevent:token\ndata:{"text":"Théorème\\n"}\n\nevent:token\ndata:{"text":"été"}\n\nevent:done\ndata:{}\n\n',
    size,
  )
  const { text, onSources } = await collect()
  expect(text).toBe('Théorème\nété')
  expect(onSources).toHaveBeenCalledWith([])
})

it('signale une coupure avant la fin', async () => {
  reply('event:token\ndata:{"text":"début"}\n\n', 1000)
  await expect(collect()).rejects.toThrow('INTERRUPTED')
})

it("transmet le code d'erreur du serveur", async () => {
  reply('event:error\ndata:{"code":"AI_UNAVAILABLE"}\n\n', 1000)
  await expect(collect()).rejects.toThrow('AI_UNAVAILABLE')
})
```

## Parcours complet

Playwright couvre les parcours validés à chaque livraison, avec un modèle simulé : un vrai modèle rend le test lent et variable. Exemple pour la première : se connecter, créer une matière, créer un cours sans chapitre, l'archiver, recharger, vérifier. Ajoute un passage `@axe-core/playwright` par écran principal, en thème clair et sombre.
