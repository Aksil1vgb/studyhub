import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { count, decimal } from '../../lib/format'
import type { Exam, ExamItem, ExamPool, ExamSummary, ExerciseDifficulty, ExerciseResult, QuizLevel } from '../../lib/types'
import { studyKey, useStudyMutation } from '../study/study'

const examsKey = [...studyKey, 'exams'] as const
const examKey = (id: string) => [...studyKey, 'exam', id]

export const useExams = () => useQuery({ queryKey: examsKey, queryFn: () => api<ExamSummary[]>('GET', '/exams') })
export const usePool = () => useQuery({ queryKey: [...examsKey, 'pool'], queryFn: () => api<ExamPool[]>('GET', '/exams/pool') })
export const useExam = (id: string) => useQuery({ queryKey: examKey(id), queryFn: () => api<Exam>('GET', `/exams/${id}`) })

export interface ExamInput {
  title: string
  courseIds: string[]
  questions: number
  levels: QuizLevel[]
  exercises: number
  /** Nulle : toutes les difficultés. */
  difficulty: ExerciseDifficulty | null
  minutes: number
  /** Cours mélangés, sinon regroupés. */
  shuffled: boolean
}

export const useStartExam = () => useStudyMutation((input: ExamInput) => api<Exam>('POST', '/exams', input))
export const useDeleteExam = () => useStudyMutation((id: string) => api('DELETE', `/exams/${id}`))

/** Enregistre une réponse. Ne relit rien d'autre : la réponse du serveur contient l'examen à jour. */
export function useSaveExamAnswer(id: string) {
  const client = useQueryClient()
  return async ({ number, question }: ExamItem, { chosen, answer }: { chosen: number[]; answer: string }) => {
    client.setQueryData(examKey(id), await api<Exam>('PUT', `/exams/${id}/answers/${number}`, question ? { chosen } : { answer }))
  }
}

function useExamMutation<Input>(id: string, action: (input: Input) => Promise<Exam>) {
  const client = useQueryClient()
  return useStudyMutation(async (input: Input) => {
    const exam = await action(input)
    client.setQueryData(examKey(id), exam)
    return exam
  })
}

export const useFinishExam = (id: string) => useExamMutation(id, () => api<Exam>('POST', `/exams/${id}/finish`))
export const useEvaluate = (id: string) =>
  useExamMutation(id, ({ number, result }: { number: number; result: ExerciseResult }) => api<Exam>('PUT', `/exams/${id}/results/${number}`, { result }))

/** Par exemple « 1:05:09 » ou « 4:07 ». */
export function clock(seconds: number): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`
}

/** Durée conseillée, arrondie à 5 minutes. */
export const suggestedMinutes = (questions: number, exercises: number) => Math.max(5, Math.ceil((questions * 1.5 + exercises * 15) / 5) * 5)

export function examState({ finishedAt, grade, pending, answered, questions, exercises }: ExamSummary): string {
  if (!finishedAt) return `En cours, ${count(answered, 'réponse')} sur ${questions + exercises}`
  return grade === null ? `${count(pending, 'exercice')} à évaluer` : `${decimal(grade)} sur 20`
}
