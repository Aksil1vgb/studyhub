import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { BackgroundJob, CompleteExercise, CorrectionKind, Exercise, ExerciseDifficulty, ExerciseLine, ExerciseResult } from '../../lib/types'
import { POLL_MS, studyKey, useMaterial, useStudyMutation } from '../study/study'

export const difficulties: { value: ExerciseDifficulty; label: string }[] = [
  { value: 'EASY', label: 'Facile' },
  { value: 'MEDIUM', label: 'Moyen' },
  { value: 'HARD', label: 'Difficile' },
]
export const difficultyLabel = (value: ExerciseDifficulty) => difficulties.find((d) => d.value === value)?.label ?? value

export const results: { value: ExerciseResult; label: string }[] = [
  { value: 'SOLVED', label: 'Réussi' },
  { value: 'PARTLY', label: 'Réussi en partie' },
  { value: 'FAILED', label: 'Pas réussi' },
]
export const resultLabel = (value: ExerciseResult) => results.find((r) => r.value === value)?.label ?? value

export const correctionLabel: Record<CorrectionKind, string> = {
  TEACHER: 'correction de l’enseignant',
  AI: 'correction de l’IA',
  COMPUTED: 'correction calculée',
  USER: 'ta correction',
}

export interface ExerciseList {
  exercises: ExerciseLine[]
  writing: BackgroundJob | null
}

export const useExercises = (courseId: string) => useMaterial<ExerciseList>(courseId, 'exercises')

export function useCollect(courseId: string) {
  return useStudyMutation((documentIds: string[]) =>
    api<{ added: number; corrections: number }>('POST', `/courses/${courseId}/exercises/collection`, { documentIds }),
  )
}

const exerciseKey = (id: string) => [...studyKey, 'exercise', id]

export function useExercise(id: string) {
  return useQuery({
    queryKey: exerciseKey(id),
    queryFn: () => api<Exercise>('GET', `/exercises/${id}`),
    refetchInterval: ({ state }) => (state.data?.guiding?.running || state.data?.reviewing?.running ? POLL_MS : false),
  })
}

/** Avec la correction : à ne lire que pour modifier l'exercice. */
export function useCompleteExercise(id: string) {
  return useQuery({ queryKey: [...exerciseKey(id), 'complete'], queryFn: () => api<CompleteExercise>('GET', `/exercises/${id}/complete`), gcTime: 0 })
}

export interface ExerciseInput {
  title: string
  statement: string
  difficulty: ExerciseDifficulty | null
  notions: string[]
  hint: string
  method: string
  solution: string
  mistakes: string
}

/** Sans `id`, ajoute un exercice. */
export function useSaveExercise(courseId: string, id?: string) {
  return useStudyMutation((input: ExerciseInput) =>
    id ? api<{ id: string }>('PUT', `/exercises/${id}`, input) : api<{ id: string }>('POST', `/courses/${courseId}/exercises`, input),
  )
}

/** Ajoute un exercice de `computed.ts`, avec sa correction. */
export function useAddComputed(courseId: string) {
  return useStudyMutation((input: ExerciseInput) => api<{ id: string }>('POST', `/courses/${courseId}/exercises/computed`, input))
}

export function useRefuseCorrection(id: string) {
  return useStudyMutation(() => api('DELETE', `/exercises/${id}/correction`))
}

export function useDiscardExercise() {
  return useStudyMutation(({ id, discarded }: { id: string; discarded: boolean }) => api('PUT', `/exercises/${id}/discarded`, { discarded }))
}

export function useDeleteExercise() {
  return useStudyMutation((id: string) => api('DELETE', `/exercises/${id}`))
}

/** Travail du modèle sur un exercice : rédiger ses aides ou relire la réponse. */
export function useExerciseJob(id: string, job: 'guide' | 'review') {
  const start = useStudyMutation(() => api('POST', `/exercises/${id}/${job}`))
  const stop = useStudyMutation(() => api('DELETE', `/exercises/${id}/${job}`))
  return { start, stop }
}

export const saveAnswer = (id: string, answer: string) => api('PUT', `/exercises/${id}/answer`, { answer })

export type Step = 'hint' | 'correction' | 'attempts' | { result: ExerciseResult }

/** Demande l'indice ou la correction, juge l'essai ou en commence un autre. */
export function useStep(id: string) {
  const client = useQueryClient()
  return useStudyMutation(async (step: Step) => {
    const exercise = await (typeof step === 'string' ? api<Exercise>('POST', `/exercises/${id}/${step}`) : api<Exercise>('POST', `/exercises/${id}/result`, step))
    client.setQueryData(exerciseKey(id), exercise)
    return exercise
  })
}
