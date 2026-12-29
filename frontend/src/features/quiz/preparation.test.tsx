import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { QuizPreparation } from '../../lib/types'
import { PreparationDialog } from './PreparationDialog'
import { PreparationStatus } from './PreparationStatus'

const calls: string[] = []

function show(reply: unknown, element = <PreparationStatus />) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url} ${String(init.body ?? '')}`.trim())
    return new Response(JSON.stringify(init.method === 'GET' ? reply : null), { headers: { 'Content-Type': 'application/json' } })
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  )
}
const course = (title: string, more: Partial<QuizPreparation>): QuizPreparation => ({
  courseId: title, title, state: 'DONE', found: 5, done: 0, total: 0, skipped: 0, message: null, ...more,
})

beforeEach(() => {
  calls.length = 0
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
})
afterEach(() => vi.unstubAllGlobals())

it('coche les cours sans question et les envoie dans l’ordre de la matière', async () => {
  const close = vi.fn()
  show(
    [
      { courseId: 'a', title: 'A', pages: 10, questions: 0 },
      { courseId: 'b', title: 'B', pages: 5, questions: 8 },
      { courseId: 'c', title: 'C', pages: 0, questions: 0 },
      { courseId: 'd', title: 'D', pages: 1, questions: 0 },
    ],
    <PreparationDialog subjectId="s" onClose={close} />,
  )
  expect(await screen.findByRole('checkbox', { name: 'A, 10 pages' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'B, 5 pages, déjà 8 questions' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'C, aucun document validé' })).toBeDisabled()
  await userEvent.click(screen.getByRole('checkbox', { name: /^A/ }))
  await userEvent.click(screen.getByRole('checkbox', { name: /^A/ }))
  expect(screen.getByText(/^11 pages à lire/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Préparer 2 cours' }))
  await vi.waitFor(() => expect(close).toHaveBeenCalled())
  expect(calls).toContain('POST /api/quiz/preparation {"courseIds":["a","d"]}')
})

it('montre l’avancement et arrête tout', async () => {
  show([course('A', {}), course('B', { state: 'RUNNING', found: 2, done: 12, total: 72 }), course('C', { state: 'WAITING', found: 0 })])
  expect(await screen.findByText('Préparation des QCM : 1 cours terminé sur 3, 7 questions.')).toBeVisible()
  expect(screen.getByText('En cours : B, 12 sur 72 pages.')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Tout arrêter' }))
  expect(calls).toContain('DELETE /api/quiz/preparation')
})

it('explique une attente, puis ce qui a manqué', async () => {
  show([course('A', { state: 'WAITING', found: 0, message: 'Ollama ne répond pas.' })])
  expect(await screen.findByText(/StudyHub réessaie tout seul. Ollama ne répond pas./)).toBeVisible()
})

it('fait le bilan', async () => {
  show([course('A', {}), course('B', { state: 'FAILED', found: 0, message: 'Le modèle n’a pas pu répondre.' }), course('C', { skipped: 2 })])
  expect(await screen.findByText('Préparation des QCM finie : 10 questions pour 2 cours.')).toBeVisible()
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['B : Le modèle n’a pas pu répondre.', 'C : 2 pages n’ont pas pu être lues.'])
  expect(screen.getByRole('button', { name: 'Masquer' })).toBeEnabled()
})

it('ne montre rien sans préparation', async () => {
  show([])
  await vi.waitFor(() => expect(calls).toHaveLength(1))
  expect(screen.queryByRole('region')).toBeNull()
})
