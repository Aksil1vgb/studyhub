import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { BackgroundJob, QuizAttempt, QuizAttemptSummary, QuizChoice, QuizLevel, QuizQuestion } from '../../lib/types'
import { forget } from '../resume/resume'
import { studyKey, useMaterial, useStudyMutation } from '../study/study'

export const levels: { value: QuizLevel; label: string }[] = [
  { value: 'KNOWLEDGE', label: 'Connaissances' },
  { value: 'UNDERSTANDING', label: 'Compréhension' },
  { value: 'APPLICATION', label: 'Application' },
  { value: 'REASONING', label: 'Raisonnement approfondi' },
]
export const levelLabel = (level: QuizLevel) => levels.find((l) => l.value === level)?.label ?? level

/** Code d'un énoncé, entre deux lignes ```. */
export const CODE = /\n*^```.*\n([\s\S]*?)\n?^```[ \t]*$\n*/m

export const withoutCode = (statement: string) => statement.split(CODE).filter((_, i) => i % 2 === 0).join(' ').trim()

/** Plus grand nombre de questions d'une série. */
export const MAX_COUNT = 50

export interface QuizOverview {
  /** Questions qui peuvent être posées, par niveau. */
  questions: Record<QuizLevel, number>
  /** Questions dont la dernière réponse était fausse. */
  mistakes: number
  attempts: QuizAttemptSummary[]
  writing: BackgroundJob | null
}

export const useQuiz = (courseId: string) => useMaterial<QuizOverview>(courseId, 'quiz')

/** Avec les réponses : à ne lire que pour gérer les questions. */
export function useQuestions(courseId: string) {
  return useQuery({
    queryKey: [...studyKey, courseId, 'quiz', 'questions'],
    queryFn: () => api<QuizQuestion[]>('GET', `/courses/${courseId}/quiz/questions`),
  })
}

export interface QuestionInput {
  level: QuizLevel
  statement: string
  choices: QuizChoice[]
}

/** Sans `id`, ajoute une question. */
export function useSaveQuestion(courseId: string, id?: string) {
  return useStudyMutation((input: QuestionInput) =>
    id ? api<QuizQuestion>('PUT', `/quiz/questions/${id}`, input) : api<QuizQuestion>('POST', `/courses/${courseId}/quiz/questions`, input),
  )
}

export function useDiscardQuestion() {
  return useStudyMutation(({ id, discarded }: { id: string; discarded: boolean }) => api('PUT', `/quiz/questions/${id}/discarded`, { discarded }))
}

export function useDeleteQuestion() {
  return useStudyMutation((id: string) => api('DELETE', `/quiz/questions/${id}`))
}

export interface StartInput {
  levels: QuizLevel[]
  count: number
  immediate: boolean
  /** Seulement les questions dont la dernière réponse était fausse. */
  mistakes: boolean
  /** Seulement les questions de cette série. */
  attemptId?: string
}

const attemptKey = (id: string) => [...studyKey, 'attempt', id]

export function useStartQuiz(courseId: string) {
  return useStudyMutation((input: StartInput) => api<QuizAttempt>('POST', `/courses/${courseId}/quiz/attempts`, input))
}

export function useAttempt(id: string) {
  return useQuery({ queryKey: attemptKey(id), queryFn: () => api<QuizAttempt>('GET', `/quiz/attempts/${id}`) })
}

/** La réponse du serveur contient la série à jour : la correction s'affiche sans attendre une seconde lecture. */
function useAttemptMutation<Input>(id: string, action: (input: Input) => Promise<QuizAttempt>) {
  const client = useQueryClient()
  return useStudyMutation(async (input: Input) => {
    const attempt = await action(input)
    client.setQueryData(attemptKey(id), attempt)
    return attempt
  })
}

export function useAnswer(id: string) {
  return useAttemptMutation(id, ({ number, chosen }: { number: number; chosen: number[] }) =>
    api<QuizAttempt>('PUT', `/quiz/attempts/${id}/answers/${number}`, { chosen }),
  )
}

export function useFinish(id: string) {
  return useAttemptMutation(id, () => api<QuizAttempt>('POST', `/quiz/attempts/${id}/finish`))
}

export function useAbandon() {
  return useStudyMutation(async (id: string) => {
    await api('DELETE', `/quiz/attempts/${id}`)
    forget('quiz', `/qcm/${id}`)
  })
}
