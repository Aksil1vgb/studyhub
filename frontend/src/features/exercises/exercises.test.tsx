import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Exercise, ExerciseAttempt, ExerciseLine } from '../../lib/types'
import { ExercisePage } from './ExercisePage'
import { ExercisesView } from './ExercisesView'

const source = { documentId: 'd', title: 'TD1', section: '', pageStart: 2, pageEnd: 2, excerpt: 'Combien ?' }
const exercise = (more: Partial<Exercise> = {}): Exercise => ({
  id: 'e', courseId: 'c', title: 'Exercice 1', statement: 'Combien ?', difficulty: 'MEDIUM', notions: ['Somme'], origin: 'DOCUMENT', edited: false,
  source, discarded: false, hasHint: true, correction: 'TEACHER', hint: null, solution: null, attempts: [], guiding: null, reviewing: null, ...more,
})
const attempt = (more: Partial<ExerciseAttempt> = {}): ExerciseAttempt => ({
  id: 'a', answer: 'Dix', hintSeen: false, review: null, startedAt: '2026-12-24T10:00:00Z', revealedAt: null, result: null, finishedAt: null, ...more,
})
const line = (id: string, more: Partial<ExerciseLine> = {}): ExerciseLine => ({
  id, title: `Exercice ${id}`, difficulty: null, notions: [], correction: null, origin: 'DOCUMENT', document: 'TD1', page: 2, discarded: false,
  started: false, lastResult: null, lastAt: null, ...more,
})
const revealed = exercise({
  attempts: [attempt({ revealedAt: '2026-12-24T10:05:00Z' })],
  solution: { method: 'Compter.', solution: 'On compte.', mistakes: '', origin: 'AI', teacher: { ...source, title: 'TD1 corrigé', excerpt: 'Douze.' } },
})

function stubApi(replies: Record<string, unknown>) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    const reply = replies[`${init?.method} ${String(url).replace(/^\/api/, '')}`]
    return new Response(JSON.stringify(reply ?? {}), { headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetch)
  return () =>
    fetch.mock.calls.filter(([url, init]) => init?.method !== 'GET' && !String(url).includes('study-time'))
      .map(([url, init]) => `${init?.method} ${String(url)} ${String(init?.body ?? '')}`.trim())
}
function show(path: string) {
  const router = createMemoryRouter(
    [{ path: '/exercices/:exerciseId', element: <ExercisePage /> }, { path: '/cours', element: <ExercisesView courseId="c" /> }],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  // jsdom n'ouvre pas les fenêtres modales.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
})
afterEach(() => vi.unstubAllGlobals())

it('enregistre la réponse avant de montrer la correction', async () => {
  const replies: Record<string, unknown> = { 'GET /exercises/e': exercise(), 'POST /exercises/e/correction': revealed }
  const calls = stubApi(replies)
  show('/exercices/e')
  await userEvent.type(await screen.findByLabelText('Ta réponse'), 'Dix')
  expect(screen.queryByText('Correction de l’enseignant')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Voir la correction' }))
  replies['GET /exercises/e'] = revealed
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Voir la correction' }))
  expect(await screen.findByText('Douze.')).toBeVisible()
  expect(screen.getByText(/la correction de l’enseignant fait foi/)).toBeVisible()
  expect(screen.queryByRole('textbox')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Réussi en partie' }))
  expect(calls()).toEqual([
    'PUT /api/exercises/e/answer {"answer":"Dix"}', 'POST /api/exercises/e/correction', 'POST /api/exercises/e/result {"result":"PARTLY"}',
  ])
})

it('fait relire la réponse et montre l’indice à la demande', async () => {
  const review = { right: ['L’idée.'], wrong: ['Le total.'], advice: 'Recompte.' }
  const calls = stubApi({
    'GET /exercises/e': exercise({ attempts: [attempt({ review })] }),
    'POST /exercises/e/hint': exercise({ hint: 'Compte.', attempts: [attempt({ review, hintSeen: true })] }),
  })
  show('/exercices/e')
  expect(await screen.findByText('Le total.')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Voir un indice' }))
  await userEvent.click(screen.getByRole('button', { name: 'Faire relire ma réponse' }))
  await vi.waitFor(() => expect(calls()).toEqual(['POST /api/exercises/e/hint', 'POST /api/exercises/e/review']))
})

it('propose de rédiger une correction seulement s’il n’y en a pas', async () => {
  const calls = stubApi({ 'GET /exercises/e': exercise({ correction: null, hasHint: false }) })
  show('/exercices/e')
  await userEvent.click(await screen.findByRole('button', { name: 'Préparer les aides' }))
  expect(screen.queryByRole('button', { name: 'Voir la correction' })).toBeNull()
  expect(calls()).toEqual(['POST /api/exercises/e/guide'])
})

it('filtre la liste et récupère les énoncés des documents', async () => {
  const calls = stubApi({
    'GET /courses/c/exercises': {
      exercises: [line('1', { correction: 'TEACHER', lastResult: 'FAILED', lastAt: '2026-12-24T10:00:00Z' }), line('2', { started: true }), line('3', { discarded: true })],
      writing: null,
    },
    'GET /courses/c/documents': [
      { id: 'td', courseId: 'c', title: 'TD1', role: 'TD', pageCount: 2 }, { id: 'cm', courseId: 'c', title: 'CM1', role: 'COURS', pageCount: 9 },
      { id: 'co', courseId: 'c', title: 'TD1 corrigé', role: 'CORRECTION', pageCount: 1 },
    ],
    'GET /analyses': ['td', 'cm', 'co'].map((documentId) => ({ documentId, state: 'VALIDATED' })),
    'POST /courses/c/exercises/collection': { added: 1, corrections: 2 },
  })
  show('/cours')
  expect(await screen.findByText('TD1, page 2, correction de l’enseignant')).toBeVisible()
  expect(screen.queryByText('Exercice 3')).toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('Afficher'), 'À refaire (1)')
  expect(screen.queryByText('Exercice 2')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Récupérer mes exercices' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(await dialog.findByRole('checkbox', { name: 'TD1, 2 pages' })).toBeChecked()
  expect(dialog.getByRole('checkbox', { name: 'CM1, 9 pages' })).not.toBeChecked()
  expect(dialog.getAllByRole('checkbox')).toHaveLength(2)
  await userEvent.click(dialog.getByRole('button', { name: 'Commencer' }))
  expect(await screen.findByText('1 énoncé ajouté, 2 corrections retrouvées.')).toBeVisible()
  expect(calls()).toEqual(['POST /api/courses/c/exercises/collection {"documentIds":["td"]}'])
})

it('modifie un exercice et retire une correction qui n’est pas la sienne', async () => {
  const calls = stubApi({
    'GET /exercises/e': exercise(),
    'GET /exercises/e/complete': {
      title: 'Exercice 1', statement: 'Combien ?', difficulty: null, notions: ['Somme'], guide: { hint: '', method: '', solution: '', mistakes: '' }, correction: source,
    },
    'PUT /exercises/e': { id: 'e' },
  })
  show('/exercices/e')
  await userEvent.click(await screen.findByRole('button', { name: 'Actions pour l’exercice' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Modifier' }))
  await userEvent.type(await screen.findByLabelText('Notions (facultatif)'), ', Produit')
  await userEvent.click(screen.getByRole('button', { name: 'Ce n’est pas la bonne, la retirer' }))
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(calls()).toEqual([
    'DELETE /api/exercises/e/correction',
    'PUT /api/exercises/e ' + JSON.stringify({
      title: 'Exercice 1', statement: 'Combien ?', notions: ['Somme', 'Produit'], hint: '', method: '', solution: '', mistakes: '', difficulty: null,
    }),
  ])
})
