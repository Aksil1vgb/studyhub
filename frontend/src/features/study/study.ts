import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { count, localDay } from '../../lib/format'
import type { BackgroundJob, Flashcard, Rating, ReviewQuestion, StudyOrigin, SummaryPoint, SummarySection, TodayReviews } from '../../lib/types'
import { organisationKey } from '../subjects/subjects'

// Avec l'organisation : supprimer un cours ou un document relit aussi les contenus qui en viennent.
export const studyKey = [...organisationKey, 'study'] as const

export const POLL_MS = 1500

/** Ce qu'un modèle local peut préparer pour un cours. */
export type Material = 'summary' | 'flashcards' | 'quiz' | 'exercises' | 'visuals'

export interface Summary {
  points: SummaryPoint[]
  writing: BackgroundJob | null
}

export interface Cards {
  cards: Flashcard[]
  writing: BackgroundJob | null
}

export function useMaterial<T extends { writing: BackgroundJob | null }>(courseId: string, material: Material) {
  return useQuery({
    queryKey: [...studyKey, courseId, material],
    queryFn: () => api<T>('GET', `/courses/${courseId}/${material}`),
    refetchInterval: ({ state }) => (state.data?.writing?.running ? POLL_MS : false),
  })
}

export const useSummary = (courseId: string) => useMaterial<Summary>(courseId, 'summary')
export const useFlashcards = (courseId: string) => useMaterial<Cards>(courseId, 'flashcards')

export function useStudyMutation<Input, Output>(action: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({ mutationFn: action, onSuccess: () => client.invalidateQueries({ queryKey: studyKey }) })
}

export function useWrite(courseId: string, material: Material) {
  return useStudyMutation((documentIds: string[]) => api('POST', `/courses/${courseId}/${material}/writing`, { documentIds }))
}

export function useStopWriting(courseId: string, material: Material) {
  return useStudyMutation(() => api('DELETE', `/courses/${courseId}/${material}/writing`))
}

/** Sans `id`, ajoute un point. */
export function useSavePoint(courseId: string, id?: string) {
  return useStudyMutation((input: { section: SummarySection; content: string }) =>
    id ? api<SummaryPoint>('PUT', `/summary-points/${id}`, input) : api<SummaryPoint>('POST', `/courses/${courseId}/summary/points`, input),
  )
}

export function useDeletePoint() {
  return useStudyMutation((id: string) => api('DELETE', `/summary-points/${id}`))
}

export function useArrangePoints(courseId: string) {
  return useStudyMutation((input: { section: SummarySection; ids: string[] }) => api('PUT', `/courses/${courseId}/summary/arrangement`, input))
}

export interface CardInput {
  question: string
  answer: string
  explanation: string
}

/** Sans `id`, ajoute une carte. */
export function useSaveCard(courseId: string, id?: string) {
  return useStudyMutation((input: CardInput) =>
    id ? api<Flashcard>('PUT', `/flashcards/${id}`, input) : api<Flashcard>('POST', `/courses/${courseId}/flashcards`, input),
  )
}

export function useDeleteCard() {
  return useStudyMutation((id: string) => api('DELETE', `/flashcards/${id}`))
}

/** Garde ou écarte des cartes proposées. */
export function useSortCards(courseId: string) {
  return useStudyMutation((input: { ids: string[]; keep: boolean }) => api('POST', `/courses/${courseId}/flashcards/sorting`, input))
}

const todayPath = (courseId: string | null, extra: number) =>
  `/reviews?day=${localDay(new Date())}&extra=${extra}${courseId ? `&courseId=${courseId}` : ''}`

/** Ce qui reste à réviser aujourd'hui, à jour après chaque réponse. */
export function useToday(courseId: string | null = null) {
  return useQuery({ queryKey: [...studyKey, 'today', courseId], queryFn: () => api<TodayReviews>('GET', todayPath(courseId, 0)) })
}

/** Cartes d'une séance. Lues une seule fois : la file avance ensuite dans la page, sans changer sous les yeux. */
export function useSession(courseId: string | null, run: number, extra: number) {
  return useQuery({
    queryKey: ['session', courseId, run],
    queryFn: () => api<TodayReviews>('GET', todayPath(courseId, extra)),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnMount: 'always',
  })
}

export function useReview() {
  return useStudyMutation(({ card, rating }: { card: Flashcard; rating: Rating }) =>
    api<ReviewQuestion>('POST', `/flashcards/${card.id}/reviews`, { number: card.reviews + 1, day: localDay(new Date()), rating }),
  )
}

export const summarySections: { value: SummarySection; label: string }[] = [
  { value: 'OBJECTIVE', label: 'Objectifs' },
  { value: 'NOTION', label: 'Notions essentielles' },
  { value: 'DEFINITION', label: 'Définitions' },
  { value: 'PROPERTY', label: 'Propriétés' },
  { value: 'THEOREM', label: 'Théorèmes et lois' },
  { value: 'METHOD', label: 'Méthodes' },
  { value: 'EXAMPLE', label: 'Exemples' },
  { value: 'PITFALL', label: 'Pièges et erreurs classiques' },
  { value: 'MEMORIZE', label: 'À mémoriser' },
]

export const ratings: { value: Rating; label: string }[] = [
  { value: 'AGAIN', label: 'À revoir' },
  { value: 'HARD', label: 'Difficile' },
  { value: 'GOOD', label: 'Bien' },
  { value: 'EASY', label: 'Facile' },
]

/** D'où vient un contenu, sans jamais attribuer au cours ce qu'un modèle a rédigé. */
export function originText({ origin, edited }: { origin: StudyOrigin; edited: boolean }): string {
  if (origin === 'USER') return 'Écrit par toi'
  const text = { AI: 'Rédigé par l’IA d’après ton cours', COMPUTED: 'Calculé par StudyHub, sans IA', DOCUMENT: 'Passage de ton cours, validé par toi' }[origin]
  return edited ? `${text}, puis modifié par toi` : text
}

export function delay(days: number): string {
  if (days === 0) return 'aujourd’hui'
  return days === 1 ? 'demain' : `dans ${count(days, 'jour')}`
}

/** File d'une séance après une réponse : une carte oubliée repasse à la fin. */
export function nextQueue([current, ...rest]: ReviewQuestion[], updated: ReviewQuestion, rating: Rating): ReviewQuestion[] {
  return current && rating === 'AGAIN' ? [...rest, updated] : rest
}
