import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Layout } from '../../app/Layout'
import type { Exercise, QuizAttempt, QuizItem } from '../../lib/types'
import { ExercisePage } from '../exercises/ExercisePage'
import { AttemptPage } from '../quiz/AttemptPage'

const item = (number: number): QuizItem => ({
  number, questionId: `q${number}`, level: 'KNOWLEDGE', statement: `Question ${number} ?`, multiple: false,
  choices: ['a', 'b'].map((text) => ({ text: `${text}${number}`, correct: null, explanation: null })),
  chosen: null, correct: null, origin: 'AI', edited: false, source: null,
})
const attempt: QuizAttempt = { id: 't', courseId: 'c', immediate: true, startedAt: '2026-12-30T10:00:00Z', finishedAt: null, items: [item(1), item(2), item(3)] }
const exercise: Exercise = {
  id: 'e', courseId: 'c', title: 'Exercice 1', statement: 'Combien ?', difficulty: null, notions: [], origin: 'USER', edited: false,
  source: null, discarded: false, hasHint: false, correction: 'USER', hint: null, solution: null, attempts: [], guiding: null, reviewing: null,
}
let replies: Record<string, unknown>

beforeEach(() => {
  localStorage.clear()
  replies = { 'GET /courses/c': { id: 'c', title: 'Mon cours' }, 'GET /quiz/attempts/t': attempt, 'GET /exercises/e': exercise }
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) =>
    new Response(JSON.stringify(replies[`${init.method} ${url.replace(/^\/api/, '')}`] ?? {}), { headers: { 'Content-Type': 'application/json' } }),
  )
})
afterEach(() => vi.unstubAllGlobals())

function show(path: string) {
  const router = createMemoryRouter(
    [{
      element: <Layout username="etudiant" />,
      children: [
        { path: '/qcm/:attemptId', element: <AttemptPage /> },
        { path: '/exercices/:exerciseId', element: <ExercisePage /> },
        { path: '*', element: <p>Autre page</p> },
      ],
    }],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}
/** Colonne de gauche : la même liste existe en haut des petits écrans. */
const side = () => within(screen.getByRole('complementary'))

it('retrouve la question et le choix coché après un détour par l’assistant', async () => {
  show('/qcm/t')
  await userEvent.click(await screen.findByRole('button', { name: 'Passer' }))
  await userEvent.click(screen.getByRole('radio', { name: 'b2' }))
  expect(side().queryByRole('link', { name: /Reprendre/ })).toBeNull()
  await userEvent.click(side().getByRole('link', { name: /Assistant/ }))
  await userEvent.click(side().getByRole('link', { name: 'Reprendre le QCM Question 2 sur 3, Mon cours' }))
  expect(await screen.findByRole('radio', { name: 'b2' })).toBeChecked()
  expect(screen.getByRole('button', { name: 'Valider' })).toBeEnabled()
})

it('oublie un QCM terminé', async () => {
  const router = show('/qcm/t')
  await screen.findByRole('group', { name: 'Question 1 ?' })
  replies['GET /quiz/attempts/t'] = { ...attempt, finishedAt: '2026-12-30T10:05:00Z' }
  await act(() => router.navigate('/ailleurs'))
  await userEvent.click(side().getByRole('link', { name: /Reprendre le QCM/ }))
  expect(await screen.findByRole('heading', { name: 'Résultat du QCM' })).toBeVisible()
  await act(() => router.navigate('/ailleurs'))
  expect(side().queryByRole('link', { name: /Reprendre/ })).toBeNull()
})

it('retrouve le dernier texte d’un exercice quitté aussitôt, à côté du QCM', async () => {
  const router = show('/qcm/t')
  await screen.findByRole('group', { name: 'Question 1 ?' })
  await act(() => router.navigate('/exercices/e'))
  await userEvent.type(await screen.findByLabelText('Ta réponse'), 'Douze')
  await act(() => router.navigate('/ailleurs'))
  expect(side().getAllByRole('link', { name: /Reprendre/ })).toHaveLength(2)
  await userEvent.click(side().getByRole('link', { name: 'Reprendre l’exercice Exercice 1, Mon cours' }))
  // Le serveur répond encore avec l'exercice d'avant.
  expect(await screen.findByLabelText('Ta réponse')).toHaveValue('Douze')
})

it('retire un travail de la liste à la demande', async () => {
  const router = show('/exercices/e')
  await screen.findByLabelText('Ta réponse')
  await act(() => router.navigate('/ailleurs'))
  await userEvent.click(side().getByRole('button', { name: 'Ne plus proposer de reprendre l’exercice' }))
  expect(side().queryByRole('link', { name: /Reprendre/ })).toBeNull()
})
