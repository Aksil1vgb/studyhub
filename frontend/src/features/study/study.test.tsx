import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Flashcard, ReviewQuestion, StudySource, SummaryPoint } from '../../lib/types'
import { FlashcardsView } from './FlashcardsView'
import { ReviewPage } from './ReviewPage'
import { delay, originText } from './study'
import { SummaryView } from './SummaryView'

const source: StudySource = { documentId: 'd', title: 'Cours 1', section: '1 Processus', pageStart: 2, pageEnd: 3, excerpt: 'Texte exact.' }
const card = (id: string, more: Partial<Flashcard> = {}): Flashcard => ({
  id, courseId: 'c', question: `Question ${id} ?`, answer: `Réponse ${id}`, explanation: '', status: 'KEPT', origin: 'AI', edited: false, source,
  dueOn: null, reviews: 0, ...more,
})
const question = (id: string, reviews = 0): ReviewQuestion => ({ card: card(id, { reviews }), days: [0, 1, 2, 8] })
const point = (id: string, more: Partial<SummaryPoint> = {}): SummaryPoint => ({
  id, section: 'NOTION', content: `Point ${id}`, origin: 'AI', edited: false, source, ...more,
})

/** Réponses par adresse, sans les paramètres. */
function stubApi(replies: Record<string, unknown>) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
    const path = String(url).replace(/^\/api|\?.*$/g, '')
    return new Response(JSON.stringify(replies[path] ?? []), { headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetch)
  return () =>
    fetch.mock.calls.filter(([, init]) => init?.method !== 'GET')
      .map(([url, init]) => ({ url, method: init?.method, body: JSON.parse(String(init?.body ?? 'null')) as unknown }))
}
const show = (element: React.ReactNode, path = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  // jsdom n'ouvre pas les fenêtres modales.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
})
afterEach(() => vi.unstubAllGlobals())

it('dit d’où vient chaque contenu', () => {
  expect(originText({ origin: 'AI', edited: false })).toBe('Rédigé par l’IA d’après ton cours')
  expect(originText({ origin: 'DOCUMENT', edited: true })).toBe('Passage de ton cours, validé par toi, puis modifié par toi')
  expect(originText({ origin: 'USER', edited: true })).toBe('Écrit par toi')
  expect([0, 1, 12].map(delay)).toEqual(['aujourd’hui', 'demain', 'dans 12 jours'])
})

it('cache la réponse, note au clavier et remet une carte oubliée à la fin', async () => {
  const calls = stubApi({
    '/reviews': { questions: [question('a'), question('b')], waiting: 0, reviewed: 0, next: null },
    '/flashcards/a/reviews': question('a', 1),
  })
  show(<ReviewPage />)
  expect(await screen.findByRole('heading', { name: 'Question a ?' })).toBeVisible()
  expect(screen.queryByText('Réponse a')).toBeNull()
  // Avant la réponse, une note au clavier ne compte pas.
  await userEvent.keyboard('[Digit3]')
  expect(screen.getByRole('button', { name: 'Voir la réponse' })).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  expect(screen.getByText('Réponse a')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Facile dans 8 jours' })).toBeVisible()
  await userEvent.keyboard('[Digit1]')

  expect(await screen.findByRole('heading', { name: 'Question b ?' })).toBeVisible()
  expect(screen.getByText('2 cartes restantes')).toBeVisible()
  expect(screen.queryByText('Réponse b')).toBeNull()
  expect(calls()).toEqual([
    { url: '/api/flashcards/a/reviews', method: 'POST', body: { number: 1, day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) as string, rating: 'AGAIN' } },
  ])
})

it('cache à nouveau la réponse d’une carte oubliée qui revient seule', async () => {
  stubApi({ '/reviews': { questions: [question('a')], waiting: 0, reviewed: 0, next: null }, '/flashcards/a/reviews': question('a', 1) })
  show(<ReviewPage />)
  await userEvent.click(await screen.findByRole('button', { name: 'Voir la réponse' }))
  await userEvent.click(screen.getByRole('button', { name: /À revoir/ }))
  expect(await screen.findByRole('button', { name: 'Voir la réponse' })).toBeVisible()
  expect(screen.queryByText('Réponse a')).toBeNull()
})

it('annonce la fin et propose d’autres cartes', async () => {
  stubApi({ '/reviews': { questions: [], waiting: 14, reviewed: 20, next: '2027-01-03' } })
  show(<ReviewPage />)
  expect(await screen.findByRole('heading', { name: 'C’est fini pour aujourd’hui' })).toBeVisible()
  expect(screen.getByText('20 cartes révisées aujourd’hui.')).toBeVisible()
  expect(screen.getByText('Prochaine révision le 3 janvier 2027.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Apprendre 10 cartes de plus' })).toBeVisible()
})

it('trie les cartes proposées', async () => {
  const calls = stubApi({
    '/courses/c/flashcards': { cards: [card('a', { status: 'PROPOSED' }), card('b', { status: 'PROPOSED' }), card('k')], writing: null },
    '/reviews': { questions: [], waiting: 0, reviewed: 0, next: null },
  })
  show(<FlashcardsView courseId="c" />)
  const section = await screen.findByRole('region', { name: 'À trier (2)' })
  await userEvent.click(within(section).getAllByRole('button', { name: 'Écarter' })[0] as HTMLElement)
  await waitFor(() => expect(within(section).getByRole('button', { name: 'Tout garder' })).toBeEnabled())
  await userEvent.click(within(section).getByRole('button', { name: 'Tout garder' }))
  await waitFor(() => expect(calls().map((c) => c.body)).toEqual([{ ids: ['a'], keep: false }, { ids: ['a', 'b'], keep: true }]))
  expect(screen.getByText('Jamais révisée')).toBeVisible()
})

it('range et modifie les points de la synthèse', async () => {
  const calls = stubApi({ '/courses/c/summary': { points: [point('a'), point('b'), point('o', { section: 'OBJECTIVE' })], writing: null } })
  show(<SummaryView courseId="c" />)
  expect((await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent)).toEqual(['Objectifs', 'Notions essentielles'])
  await userEvent.click(screen.getByRole('button', { name: 'Actions pour le point 1, Notions essentielles' }))
  expect(screen.getByRole('menuitem', { name: 'Monter' })).toBeDisabled()
  await userEvent.click(screen.getByRole('menuitem', { name: 'Descendre' }))
  await waitFor(() => expect(calls()).toEqual([{ url: '/api/courses/c/summary/arrangement', method: 'PUT', body: { section: 'NOTION', ids: ['b', 'a'] } }]))
  await userEvent.click(screen.getByRole('button', { name: 'Actions pour le point 2, Notions essentielles' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Modifier' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Contenu' }), ' bis')
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls()[1]).toEqual({ url: '/api/summary-points/b', method: 'PUT', body: { section: 'NOTION', content: 'Point b bis' } }))
})

it('ne lit que des documents validés, les cours d’abord', async () => {
  const documentOf = (id: string, role: string) => ({ id, courseId: 'c', title: id, role, pageCount: 4 })
  const calls = stubApi({
    '/courses/c/summary': { points: [], writing: null },
    '/courses/c/documents': [documentOf('Cours', 'COURS'), documentOf('TD', 'TD'), documentOf('Brouillon', 'COURS')],
    '/analyses': [['Cours', 'VALIDATED'], ['TD', 'VALIDATED'], ['Brouillon', 'TO_REVIEW']].map(([documentId, state]) => ({ documentId, courseId: 'c', state })),
  })
  show(<SummaryView courseId="c" />)
  await userEvent.click(await screen.findByRole('button', { name: 'Rédiger la synthèse' }))
  expect(await screen.findByRole('checkbox', { name: 'Cours, 4 pages' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'TD, 4 pages' })).not.toBeChecked()
  expect(screen.queryByRole('checkbox', { name: /Brouillon/ })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Commencer' }))
  await waitFor(() => expect(calls()).toEqual([{ url: '/api/courses/c/summary/writing', method: 'POST', body: { documentIds: ['Cours'] } }]))
})
