import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Visual, VisualConfig } from '../../lib/types'
import VisualPage from './VisualPage'
import { VisualsView } from './VisualsView'

// Le dessin a besoin d'un vrai navigateur : il est vérifié dans les parcours. Ici, on lit sa description.
vi.mock('./NetworkCanvas', () => ({
  default: ({ description, nodes }: { description: string; nodes: { name: string; tone?: string }[] }) => (
    <figure aria-label={description}>Actifs : {nodes.filter((n) => n.tone === 'current').map((n) => n.name).join(', ')}</figure>
  ),
}))

const visual = (config: VisualConfig, more: Partial<Visual> = {}): Visual => ({
  id: 'v', courseId: 'c', title: 'Mon visuel', note: '', config, origin: 'USER', edited: false, source: null, discarded: false, ...more,
})
const nfa: VisualConfig = {
  kind: 'AUTOMATON', states: ['q0', 'q1', 'q2'], initial: ['q0'], accepting: ['q2'],
  transitions: [{ from: 'q0', symbol: 'a', to: 'q0' }, { from: 'q0', symbol: 'b', to: 'q0' }, { from: 'q0', symbol: 'a', to: 'q1' }, { from: 'q1', symbol: 'b', to: 'q2' }],
}

function show(replies: Record<string, unknown>, path = '/visuels/v') {
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    const reply = replies[`${init?.method} ${String(url).replace(/^\/api/, '')}`]
    return new Response(JSON.stringify(reply ?? {}), { headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetch)
  const router = createMemoryRouter([{ path: '/visuels/:visualId', element: <VisualPage /> }, { path: '/cours', element: <VisualsView courseId="c" /> }], { initialEntries: [path] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return (method: string, end: string) => {
    const call = fetch.mock.calls.find(([url, init]) => init?.method === method && String(url).endsWith(end))
    return call && (JSON.parse(String(call[1]?.body)) as unknown)
  }
}

beforeEach(() => {
  // jsdom n'ouvre pas les fenêtres modales.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
})
afterEach(() => vi.unstubAllGlobals())

it('lit un mot étape par étape, sur l’AFN puis sur l’AFD', async () => {
  show({ 'GET /visuals/v': visual(nfa) })
  await userEvent.type(await screen.findByLabelText('Mot à lire'), 'ab')
  const next = () => userEvent.click(screen.getByRole('button', { name: 'Étape suivante' }))
  expect(screen.getByText('Actifs : q0')).toBeVisible()
  await next()
  expect(screen.getByText('Il lit a et passe dans l’un des états q0, q1.')).toBeVisible()
  await next()
  expect(screen.getByText('Le mot ab est accepté : q2 est final.')).toBeVisible()
  await userEvent.selectOptions(screen.getByLabelText('Automate montré'), 'subsets')
  await next()
  await next()
  expect(screen.getByText('Actifs : {q0, q2}')).toBeVisible()
  expect(screen.getByRole('rowheader', { name: /\{q0, q2\}\s*final/ })).toBeVisible()
})

it('recalcule l’ordonnancement quand on change une durée, sans rien enregistrer', async () => {
  const sent = show({ 'GET /visuals/v': visual({ kind: 'SCHEDULING', processes: [{ name: 'P1', arrival: 0, duration: 4 }, { name: 'P2', arrival: 0, duration: 2 }], quantum: 1 }) })
  const mean = (name: RegExp) => within(screen.getByRole('row', { name })).getAllByRole('cell')[0]
  const duration = await screen.findByLabelText('Durée de P1')
  expect(mean(/^FCFS/)).toHaveTextContent('2')
  await userEvent.clear(duration)
  await userEvent.type(duration, '8')
  expect(mean(/^FCFS/)).toHaveTextContent('4')
  expect(mean(/^SJF/)).toHaveTextContent('1')
  await userEvent.click(screen.getByRole('button', { name: 'Revenir aux valeurs enregistrées' }))
  expect(mean(/^FCFS/)).toHaveTextContent('2')
  expect(screen.getByLabelText('Durée de P1')).toHaveValue(4)
  expect(sent('PUT', '/visuals/v')).toBeUndefined()
})

it('dérive un mot, ou laisse choisir les règles', async () => {
  show({ 'GET /visuals/v': visual({ kind: 'GRAMMAR', start: 'S', rules: [{ left: 'S', right: 'aSb' }, { left: 'S', right: '' }] }) })
  await userEvent.type(await screen.findByLabelText('Mot à engendrer'), 'aab{Enter}')
  expect(screen.getByText('Le mot aab n’est pas engendré par cette grammaire.')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'S → aSb' }))
  await userEvent.click(screen.getByRole('button', { name: 'S → ε' }))
  expect(screen.getByText('S ⇒ aSb ⇒ ab')).toBeVisible()
  expect(screen.getByText('Il ne reste aucune variable : le mot ab est engendré.')).toBeVisible()
})

it('construit l’automate d’une expression et lit un mot', async () => {
  show({ 'GET /visuals/v': visual({ kind: 'REGEX', expression: '(a|b)*ab' }) })
  expect(await screen.findByText('(a₁ | b₂)*a₃b₄')).toBeVisible()
  expect(screen.getByRole('row', { name: '3 a 4' })).toBeVisible()
  await userEvent.type(screen.getByLabelText('Mot à lire'), 'ab')
  await userEvent.click(screen.getByRole('button', { name: 'Étape suivante' }))
  await userEvent.click(screen.getByRole('button', { name: 'Étape suivante' }))
  expect(screen.getByText('Le mot ab est accepté : 4 est final.')).toBeVisible()
  await userEvent.type(screen.getByLabelText('Expression'), '(')
  expect(screen.getByText(/Il manque une expression/)).toBeVisible()
})

it('traduit une adresse, ou signale qu’elle sort du segment', async () => {
  show({ 'GET /visuals/v': visual({ kind: 'SEGMENTATION', segments: [{ name: 'Code', base: 1400, limit: 1000 }, { name: 'Pile', base: 4300, limit: 400 }] }) })
  const offset = await screen.findByLabelText('Décalage')
  await userEvent.clear(offset)
  await userEvent.type(offset, '500')
  expect(screen.getByText('Adresse physique : 1400 + 500 = 1900')).toBeVisible()
  await userEvent.selectOptions(screen.getByLabelText('Segment'), '1, Pile')
  expect(screen.getByText(/L’adresse sort du segment/)).toBeVisible()
  await userEvent.clear(screen.getByLabelText('Base de Pile'))
  await userEvent.type(screen.getByLabelText('Base de Pile'), '2000')
  expect(screen.getByText('Code et Pile se chevauchent : ils partagent des adresses.')).toBeVisible()
})

it('mesure à nouveau quand un point bouge', async () => {
  show({ 'GET /visuals/v': visual({ kind: 'GEOMETRY', points: [{ name: 'A', x: 0, y: 0 }, { name: 'B', x: 4, y: 0 }, { name: 'C', x: 0, y: 3 }], figures: [{ shape: 'POLYGON', points: ['A', 'B', 'C'] }, { shape: 'LINE', points: ['B', 'C'] }] }) })
  expect(await screen.findByText(/périmètre 12, aire 6/)).toBeVisible()
  expect(screen.getByText('Droite (BC) : y = -0,75x + 3')).toBeVisible()
  await userEvent.clear(screen.getByLabelText('y de C'))
  await userEvent.type(screen.getByLabelText('y de C'), '6')
  expect(screen.getByText(/aire 12/)).toBeVisible()
})

it('signale une fonction illisible au lieu de casser la page', async () => {
  show({ 'GET /visuals/v': visual({ kind: 'FUNCTION', expressions: ['x + * 2'], parameters: [], from: 0, to: 1 }) })
  expect(await screen.findByRole('alert')).toHaveTextContent('n’est pas à sa place')
})

it('dit qui a proposé un visuel et qui fait les calculs', async () => {
  const source = { documentId: 'd', title: 'Cours', section: '', pageStart: 2, pageEnd: 2, excerpt: 'Un automate…' }
  show({ 'GET /visuals/v': visual(nfa, { origin: 'AI', source }) })
  expect(await screen.findByText(/compare-les à ton cours.*Les calculs sont faits par StudyHub/)).toBeVisible()
  expect(screen.getByText(/Rédigé par l’IA d’après ton cours : Cours, page 2/)).toBeVisible()
})

it('ajoute un graphe écrit à la main, et refuse une ligne incomplète avant l’envoi', async () => {
  const sent = show({ 'GET /courses/c/visuals': { visuals: [], writing: null }, 'POST /courses/c/visuals': visual(nfa), 'GET /visuals/v': visual(nfa) }, '/cours')
  await userEvent.click(await screen.findByRole('button', { name: 'Nouveau visuel' }))
  await userEvent.selectOptions(screen.getByLabelText('Sorte de visuel'), 'GRAPH')
  await userEvent.type(screen.getByLabelText('Titre'), 'Villes')
  await userEvent.type(screen.getByLabelText('Arêtes'), 'A')
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(screen.getByRole('alert')).toHaveTextContent('« A » ne suit pas le modèle')
  await userEvent.type(screen.getByLabelText('Arêtes'), ' B 4')
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByLabelText('Mot à lire')).toBeVisible()
  expect(sent('POST', '/courses/c/visuals')).toEqual({ title: 'Villes', note: '', config: { kind: 'GRAPH', directed: false, nodes: ['A', 'B'], edges: [{ from: 'A', to: 'B', weight: 4 }] } })
})
