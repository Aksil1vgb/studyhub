import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CourseProgress, Exam, ExamItem, Standing } from '../../lib/types'
import { conditions } from '../progress/progress'
import { ProgressView } from '../progress/ProgressView'
import { StatisticsPage } from '../progress/StatisticsPage'
import { ExamPage } from './ExamPage'
import { clock, suggestedMinutes } from './exams'
import { ExamsPage } from './ExamsPage'

const question = (number: number, chosen: number[] | null = null, correct: boolean | null = null): ExamItem => ({
  number, courseId: 'c', course: 'Graphes', exercise: null, answer: '', result: null,
  question: {
    number, questionId: `q${number}`, level: 'KNOWLEDGE', statement: `Question ${number} ?`, multiple: false, chosen, correct,
    choices: ['a', 'b'].map((text, i) => ({ text: `${text}${number}`, correct: correct === null ? null : i === 0, explanation: correct === null ? null : `Car ${text}.` })),
    origin: 'USER', edited: false, source: null,
  },
})
const exercise = (number: number, more: Partial<ExamItem> = {}, solution: string | null = null): ExamItem => ({
  number, courseId: 'd', course: 'Systèmes', question: null, answer: '', result: null,
  exercise: {
    exerciseId: 'e', title: 'Démonstration', statement: 'Démontre.', difficulty: null, origin: 'USER', edited: false, source: null,
    solution: solution === null ? null : { method: '', solution, mistakes: '', origin: 'USER', teacher: null },
  },
  ...more,
})
const exam = (items: ExamItem[], more: Partial<Exam> = {}, summary: Partial<Exam['summary']> = {}): Exam => ({
  summary: {
    id: 'x', title: 'Blanc', minutes: 30, startedAt: '2026-12-24T10:00:00Z', finishedAt: null, secondsLeft: 1800, questions: 1, exercises: 1,
    answered: 0, grade: null, pending: 0, ...summary,
  },
  points: 0, total: 6, courses: [], skills: [], items, ...more,
})

type Reply = unknown
function stubApi(replies: Record<string, Reply>) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>(async (url, init) => {
    const key = `${init?.method} ${String(url).replace(/^\/api/, '').replace(/\?.*/, '')}`
    if (init?.method !== 'GET' && !key.includes('/activity')) calls.push(`${key} ${String(init?.body ?? '')}`)
    // Le serveur retient l'examen commencé ou terminé.
    if (key === 'POST /exams/x/finish') replies['GET /exams/x'] = replies[key]
    if (key === 'POST /exams') replies['GET /exams'] = [(replies[key] as Exam).summary]
    return new Response(JSON.stringify(replies[key] ?? {}), { headers: { 'Content-Type': 'application/json' } })
  }))
  return calls
}
function show(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/examens', element: <ExamsPage /> },
      { path: '/examens/:examId', element: <ExamPage /> },
      { path: '/statistiques', element: <StatisticsPage /> },
      { path: '/progression', element: <ProgressView courseId="c" /> },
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
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('écrit le temps et propose une durée', () => {
  expect([clock(247), clock(3909), clock(0)]).toEqual(['4:07', '1:05:09', '0:00'])
  expect([suggestedMinutes(20, 1), suggestedMinutes(1, 0)]).toEqual([45, 5])
})

it('compte ce qui est disponible et envoie les choix', async () => {
  const subject = { id: 's', name: 'Informatique', description: '', color: 'bleu', icon: 'livre', archived: false, courseCount: 2 }
  const calls = stubApi({
    'GET /exams': [], 'GET /subjects': [subject], 'POST /exams': exam([question(1)]), 'GET /exams/x': exam([question(1)]),
    'GET /exams/pool': [
      { courseId: 'c', title: 'Graphes', subjectId: 's', questions: { KNOWLEDGE: 4, REASONING: 3 }, exercises: { EASY: 2 }, unrated: 1 },
      { courseId: 'd', title: 'Systèmes', subjectId: 's', questions: { KNOWLEDGE: 2 }, exercises: {}, unrated: 0 },
    ],
  })
  const router = show('/examens')
  expect(await screen.findByRole('button', { name: 'Commencer l’examen' })).toBeDisabled()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Informatique' }))
  expect(screen.getByLabelText('Questions de QCM')).toHaveValue(9)
  expect(screen.getByText('3 exercices corrigés disponibles. 5 points chacun.')).toBeVisible()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Raisonnement approfondi' }))
  await userEvent.selectOptions(screen.getByLabelText('Difficulté des exercices'), 'Facile')
  expect(screen.getByText('6 questions disponibles. 1 point chacune.')).toBeVisible()
  expect(screen.getByText('2 exercices corrigés disponibles. 5 points chacun.')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Commencer l’examen' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/examens/x'))
  expect(JSON.parse((calls[0] ?? '').replace('POST /exams ', ''))).toMatchObject({
    courseIds: ['c', 'd'], questions: 6, exercises: 1, levels: ['KNOWLEDGE', 'UNDERSTANDING', 'APPLICATION'], difficulty: 'EASY', minutes: 25, shuffled: true,
  })
})

it('enregistre chaque réponse et termine après confirmation', async () => {
  const finished = exam([question(1, [1], false), exercise(2, { answer: 'Ma preuve' }, 'La preuve')], { points: 0 }, { finishedAt: '2026-12-24T10:10:00Z', secondsLeft: null, pending: 1, answered: 2 })
  const calls = stubApi({
    'GET /exams/x': exam([question(1), exercise(2)]),
    'PUT /exams/x/answers/1': exam([question(1, [1]), exercise(2)]),
    'PUT /exams/x/answers/2': exam([question(1, [1]), exercise(2, { answer: 'Ma preuve' })]),
    'POST /exams/x/finish': finished,
  })
  show('/examens/x')
  await userEvent.click(await screen.findByRole('radio', { name: 'b1' }))
  expect(await screen.findByRole('button', { name: 'Question 1, réponse enregistrée' })).toBeVisible()
  expect(screen.queryByText(/Car a/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Suivante' }))
  await userEvent.type(screen.getByLabelText('Ta réponse'), 'Ma preuve')
  await userEvent.click(screen.getByRole('button', { name: 'Terminer l’examen' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Terminer et voir la correction' }))
  // Le texte pas encore enregistré part avant la fin.
  expect(await screen.findByText('Il te reste 1 exercice à évaluer')).toBeVisible()
  expect(calls).toEqual(['PUT /exams/x/answers/1 {"chosen":[1]}', 'PUT /exams/x/answers/2 {"answer":"Ma preuve"}', 'POST /exams/x/finish '])
  expect(screen.getByText('La preuve')).toBeVisible()
})

it('termine seul quand le temps est écoulé', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const calls = stubApi({
    'GET /exams/x': exam([question(1)], {}, { secondsLeft: 40 }),
    'POST /exams/x/finish': exam([question(1, null, false)], {}, { finishedAt: '2026-12-24T10:30:00Z', grade: 0 }),
  })
  show('/examens/x')
  expect(await screen.findByText('Il reste moins d’une minute.')).toBeVisible()
  await act(() => vi.advanceTimersByTimeAsync(41_000))
  expect(calls).toEqual(['POST /exams/x/finish '])
})

it('montre la note, l’analyse et les conseils', async () => {
  stubApi({
    'GET /exams/x': exam([question(1, [0], true), question(2, null, false)], {
      points: 1, total: 2,
      courses: [{ courseId: 'c', title: 'Graphes', points: 1, total: 1, weak: false }, { courseId: 'd', title: 'Systèmes', points: 0, total: 1, weak: true }],
      skills: [{ skill: 'KNOWLEDGE', points: 1, total: 2 }],
    }, { finishedAt: '2026-12-24T10:10:00Z', grade: 10, answered: 1 }),
  })
  show('/examens/x')
  expect(await screen.findByRole('region', { name: 'Note' })).toHaveTextContent('10 sur 201 sur 2 points')
  expect(screen.getByRole('link', { name: 'Relire la synthèse' })).toHaveAttribute('href', '/cours/d/synthese')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Seulement mes erreurs (1)' }))
  expect(screen.queryByRole('heading', { name: 'Question 1 ?' })).toBeNull()
  expect(screen.getByRole('heading', { name: 'Question 2 ?' })).toBeVisible()
})

const standing = (more: Partial<Standing> = {}): Standing => ({
  status: 'IN_PROGRESS', reasons: [], answers: 8, recentAnswers: 8, recentPoints: 4, practised: false, spacedDays: 2, lateCards: 0,
  lastTraining: '2026-12-23', strong: false, weak: true, ...more,
})
const course = (more: Partial<CourseProgress> = {}): CourseProgress => ({
  courseId: 'c', title: 'Graphes', subjectId: 's', standing: standing(), skills: { KNOWLEDGE: { points: 4, answers: 8 } }, seconds: 3900, cards: null, ...more,
})
const week = { start: '2026-12-21', points: 4, answers: 8, seconds: 3900 }

it('dit ce qui manque pour maîtriser un cours', async () => {
  expect(conditions(standing()).map((c) => c.met)).toEqual([false, false, false, false, true, true])
  expect(conditions(standing({ answers: 20, recentAnswers: 20, recentPoints: 17, practised: true, spacedDays: 7 })).every((c) => c.met)).toBe(true)
  stubApi({
    'GET /courses/c/progress': {
      courses: [course()], weeks: [week], planned: [], misses: [{ courseId: 'c', itemId: 'q', skill: 'KNOWLEDGE', title: 'Ratée ?', times: 3, lastAt: '2026-12-23T10:00:00Z' }],
    },
  })
  show('/progression')
  expect(await screen.findByRole('heading', { name: 'En cours' })).toBeVisible()
  expect(screen.getByText('4 sur 8, soit 50 %')).toBeVisible()
  expect(screen.getByText('3 échecs de suite, connaissances')).toBeVisible()
})

it('résume tous les cours sans inventer de pourcentage de maîtrise', async () => {
  const subject = { id: 's', name: 'Informatique', description: '', color: 'bleu', icon: 'livre', archived: false, courseCount: 2 }
  stubApi({
    'GET /subjects': [subject], 'GET /exams': [],
    'GET /progress': {
      courses: [course(), course({ courseId: 'd', title: 'Systèmes', standing: standing({ status: 'NOT_STARTED', answers: 0, recentAnswers: 0, recentPoints: 0, weak: false }), skills: {}, seconds: 0 })],
      weeks: [week], misses: [], planned: [{ day: '2026-12-25', courseId: 'c', cards: 3 }],
    },
  })
  show('/statistiques')
  expect(await screen.findByText('1 en cours, 1 non commencé')).toBeVisible()
  expect(screen.getByRole('link', { name: /50\s% sur les 8 dernières réponses/ })).toHaveAttribute('href', '/cours/c/progression')
  expect(screen.getByText('3 cartes')).toBeVisible()
  expect(screen.queryByText(/maîtrise :/i)).toBeNull()
})
