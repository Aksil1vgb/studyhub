import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { QuizAttempt, QuizItem, QuizQuestion } from '../../lib/types'
import DocumentPage from '../documents/DocumentPage'
import { AttemptPage } from './AttemptPage'
import { QuizView } from './QuizView'

const item = (number: number, more: Partial<QuizItem> = {}): QuizItem => ({
  number, questionId: `q${number}`, level: 'KNOWLEDGE', statement: `Question ${number} ?`, multiple: false,
  choices: ['a', 'b'].map((text) => ({ text: `${text}${number}`, correct: null, explanation: null })),
  chosen: null, correct: null, origin: 'AI', edited: false, source: null, ...more,
})
/** Premier choix juste. */
const corrected = (number: number, chosen: number[] | null): QuizItem =>
  item(number, {
    chosen, correct: chosen?.[0] === 0,
    choices: ['a', 'b'].map((text, i) => ({ text: `${text}${number}`, correct: i === 0, explanation: `Car ${text}.` })),
  })
const attempt = (items: QuizItem[], more: Partial<QuizAttempt> = {}): QuizAttempt => ({
  id: 't', courseId: 'c', immediate: true, startedAt: '2026-12-24T10:00:00Z', finishedAt: null, items, ...more,
})
const question: QuizQuestion = {
  id: 'q', courseId: 'c', level: 'REASONING', statement: 'À gérer ?', origin: 'USER', edited: false, source: null, discarded: true,
  choices: [{ text: 'oui', correct: true, explanation: '' }, { text: 'non', correct: false, explanation: 'Contresens.' }],
}
const overview = {
  questions: { KNOWLEDGE: 12, UNDERSTANDING: 3, APPLICATION: 0, REASONING: 1 }, mistakes: 2, writing: null,
  attempts: [
    { id: 't2', immediate: true, startedAt: '2026-12-24T10:00:00Z', finishedAt: null, total: 5, answered: 2, right: 0 },
    { id: 't1', immediate: true, startedAt: '2026-12-23T10:00:00Z', finishedAt: '2026-12-23T10:05:00Z', total: 10, answered: 10, right: 7 },
  ],
}

/** Réponses par méthode et adresse. */
function stubApi(replies: Record<string, unknown>) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    const reply = replies[`${init?.method} ${String(url).replace(/^\/api/, '')}`]
    return new Response(JSON.stringify(reply ?? {}), { headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetch)
  return () =>
    fetch.mock.calls.filter(([url, init]) => init?.method !== 'GET' && !String(url).includes('study-time'))
      .map(([url, init]) => `${init?.method} ${String(url)} ${String(init?.body ?? '')}`)
}
function show(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/qcm/:attemptId', element: <AttemptPage /> },
      { path: '/cours', element: <QuizView courseId="c" /> },
      { path: '/documents/:documentId', element: <DocumentPage /> },
    ],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

beforeEach(() => {
  // jsdom n'ouvre pas les fenêtres modales.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
})
afterEach(() => vi.unstubAllGlobals())
vi.mock('../documents/DocumentView', () => ({ DocumentView: () => null }))

const source = { documentId: 'd', title: 'Diapos 1', pageStart: 72, pageEnd: 72, section: '', excerpt: 'Un extrait.' }
const openDocument = async (summary: HTMLElement) => {
  await userEvent.click(summary)
  await userEvent.click(screen.getByRole('link', { name: 'Ouvrir le document à cette page' }))
}

it('revient du document à la question quittée', async () => {
  stubApi({
    'GET /quiz/attempts/t': attempt([corrected(1, [0]), { ...corrected(2, [0]), source }, item(3)]),
    'GET /analyses': [], 'GET /documents/d': { id: 'd', courseId: 'c', title: 'Diapos 1', kind: 'COURSE', pageCount: 72, lastPage: 1 },
  })
  const router = show('/qcm/t')
  // La première question sans réponse est la troisième.
  await userEvent.click(await screen.findByRole('button', { name: 'Précédente' }))
  await openDocument(screen.getByText(/Diapos 1, page 72/))
  await userEvent.click(await screen.findByRole('link', { name: 'Retour au QCM' }))
  expect(await screen.findByText(/^Question 2 sur 3/)).toBeVisible()
  // La flèche « en arrière » mène au document, puis à la même question.
  await act(() => router.navigate(-2))
  expect(await screen.findByText(/^Question 2 sur 3/)).toBeVisible()
})

it('revient à la correction de la question dans une série finie', async () => {
  const scroll = vi.fn()
  HTMLElement.prototype.scrollIntoView = scroll
  stubApi({
    'GET /quiz/attempts/t': attempt([corrected(1, [0]), { ...corrected(2, [0]), source }], { finishedAt: '2026-12-24T10:05:00Z' }),
    'GET /analyses': [], 'GET /documents/d': { id: 'd', courseId: 'c', title: 'Diapos 1', kind: 'COURSE', pageCount: 72, lastPage: 1 },
  })
  show('/qcm/t')
  const summary = await screen.findByText(/Diapos 1, page 72/)
  expect(scroll).not.toHaveBeenCalled()
  await openDocument(summary)
  await userEvent.click(await screen.findByRole('link', { name: 'Retour au QCM' }))
  expect(await screen.findByText('2 bonnes réponses sur 2')).toBeVisible()
  expect(scroll.mock.contexts[0]).toHaveTextContent('Question 2')
})

it('n’affiche pas ce retour quand le document est ouvert depuis le cours', async () => {
  stubApi({ 'GET /analyses': [], 'GET /documents/d': { id: 'd', courseId: 'c', title: 'Diapos 1', kind: 'COURSE', pageCount: 72, lastPage: 1 } })
  show('/documents/d')
  expect(await screen.findByRole('heading', { name: 'Diapos 1' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Retour au QCM' })).toBeNull()
})

it('corrige chaque réponse aussitôt, sans rien dévoiler avant', async () => {
  const calls = stubApi({
    'GET /quiz/attempts/t': attempt([item(1), item(2)]),
    'PUT /quiz/attempts/t/answers/1': attempt([corrected(1, [1]), item(2)]),
  })
  show('/qcm/t')
  expect(await screen.findByRole('group', { name: 'Question 1 ?' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Valider' })).toBeDisabled()
  expect(screen.queryByText(/Car a/)).toBeNull()
  // La seconde lecture de la série doit rendre la même correction.
  stubApi({ 'GET /quiz/attempts/t': attempt([corrected(1, [1]), item(2)]), 'PUT /quiz/attempts/t/answers/1': attempt([corrected(1, [1]), item(2)]) })
  await userEvent.click(screen.getByRole('radio', { name: 'b1' }))
  await userEvent.click(screen.getByRole('button', { name: 'Valider' }))
  expect(await screen.findByText('Mauvaise réponse')).toBeVisible()
  expect(screen.getByText('Faux, ton choix.')).toBeVisible()
  expect(screen.getByText('Car a.', { exact: false })).toBeVisible()
  expect(calls()).toEqual([])
  await userEvent.click(screen.getByRole('button', { name: 'Suivante' }))
  expect(screen.getByRole('group', { name: 'Question 2 ?' })).toBeVisible()
  expect(screen.getByText('1 question sans réponse comptera comme fausse.')).toBeVisible()
})

it('affiche le code d’une question à part, sans ses marques', async () => {
  const statement = 'Que vaut y ?\n\n```\nint y = 1;\n  y++;\n```'
  stubApi({ 'GET /quiz/attempts/t': attempt([item(1, { statement })]) })
  show('/qcm/t')
  const code = await screen.findByText(/int y = 1;/)
  expect(code.tagName).toBe('CODE')
  expect(code.textContent).toBe('int y = 1;\n  y++;')
  expect(screen.getByRole('group')).not.toHaveTextContent('```')
})

it('envoie tous les choix cochés et continue sans corriger', async () => {
  const start = attempt([item(1, { multiple: true }), item(2)], { immediate: false })
  const calls = stubApi({
    'GET /quiz/attempts/t': start,
    'PUT /quiz/attempts/t/answers/1': attempt([item(1, { multiple: true, chosen: [0, 1] }), item(2)], { immediate: false }),
  })
  show('/qcm/t')
  await userEvent.click(await screen.findByRole('checkbox', { name: 'a1' }))
  await userEvent.click(screen.getByRole('checkbox', { name: 'b1' }))
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer et continuer' }))
  expect(await screen.findByRole('group', { name: 'Question 2 ?' })).toBeVisible()
  expect(calls()).toEqual(['PUT /api/quiz/attempts/t/answers/1 {"chosen":[0,1]}'])
})

it('montre le résultat par niveau et relance les erreurs', async () => {
  const done = attempt([corrected(1, [0]), corrected(2, null)], { finishedAt: '2026-12-24T10:05:00Z' })
  const calls = stubApi({ 'GET /quiz/attempts/t': done, 'GET /courses/c': { id: 'c', title: 'Mon cours' }, 'POST /courses/c/quiz/attempts': attempt([item(1)], { id: 'n' }) })
  const router = show('/qcm/t')
  expect(await screen.findByText('1 bonne réponse sur 2')).toBeVisible()
  expect(await screen.findByRole('link', { name: 'Retour : Mon cours' })).toHaveAttribute('href', '/cours/c/qcm')
  expect(screen.getByText('Connaissances : 1 sur 2')).toBeVisible()
  expect(screen.getByText('Sans réponse')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Refaire mes erreurs' }))
  expect(calls()[0]).toContain('"mistakes":true,"attemptId":"t"')
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/qcm/n'))
})

it('choisit une série et montre l’historique', async () => {
  const calls = stubApi({ 'GET /courses/c/quiz': overview, 'POST /courses/c/quiz/attempts': attempt([item(1)]) })
  show('/cours')
  expect(await screen.findByRole('checkbox', { name: 'Application, aucune question' })).toBeDisabled()
  expect(screen.getByText('En cours, 2 réponses sur 5')).toBeVisible()
  expect(screen.getByText('7 bonnes réponses sur 10')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Travailler mes erreurs (2)' })).toBeEnabled()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Connaissances, 12 questions' }))
  await userEvent.click(screen.getByRole('radio', { name: 'À la fin de la série' }))
  await userEvent.click(screen.getByRole('button', { name: 'Commencer (4 questions)' }))
  expect(calls()).toEqual([
    'POST /api/courses/c/quiz/attempts {"levels":["UNDERSTANDING","REASONING"],"count":10,"immediate":false,"mistakes":false}',
  ])
})

it('ne montre les réponses que pour gérer les questions', async () => {
  const calls = stubApi({ 'GET /courses/c/quiz': overview, 'GET /courses/c/quiz/questions': [question] })
  show('/cours')
  const manage = await screen.findByRole('button', { name: 'Gérer les questions' })
  expect(screen.queryByText('À gérer ?')).toBeNull()
  await userEvent.click(manage)
  expect(await screen.findByText('Raisonnement approfondi, écartée')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Actions pour la question « À gérer ? »' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Reprendre' }))
  await userEvent.click(screen.getByRole('button', { name: 'Actions pour la question « À gérer ? »' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Modifier' }))
  const dialog = within(screen.getByRole('dialog'))
  await userEvent.click(dialog.getByRole('button', { name: 'Ajouter un choix' }))
  await userEvent.type(dialog.getByLabelText('Choix 3'), 'peut-être')
  await userEvent.click(dialog.getByRole('button', { name: 'Enregistrer' }))
  expect(calls()).toEqual([
    'PUT /api/quiz/questions/q/discarded {"discarded":false}',
    'PUT /api/quiz/questions/q ' + JSON.stringify({
      level: 'REASONING', statement: 'À gérer ?', choices: [...question.choices, { text: 'peut-être', correct: false, explanation: '' }],
    }),
  ])
})
