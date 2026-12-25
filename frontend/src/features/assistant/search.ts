import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Course, SearchStatus } from '../../lib/types'
import { analysisKey } from '../analysis/analysis'
import type { Scope } from './conversations'

const POLL_MS = 3000

/** Documents que l'assistant peut utiliser. Relu tant que certains se préparent, et après chaque validation. */
export function useSearchStatus() {
  return useQuery({
    queryKey: [...analysisKey, 'recherche'],
    queryFn: () => api<SearchStatus>('GET', '/search/status'),
    refetchInterval: ({ state }) => (state.data?.waiting ? POLL_MS : false),
  })
}

/** Nombre de documents utilisables pour un cours, une matière, ou tous les cours. */
export function readyDocuments(status: SearchStatus, scope: Scope, courses: Course[]): number {
  return status.courses
    .filter(({ courseId }) => {
      if (scope.courseId) return courseId === scope.courseId
      if (scope.subjectId) return courses.some((c) => c.id === courseId && c.subjectId === scope.subjectId)
      return true
    })
    .reduce((total, { documents }) => total + documents, 0)
}

const words = (text: string) => new Set(text.toLowerCase().match(/\p{L}{4,}/gu))

/** Fin de l'extrait à partir de la phrase qui ressemble le plus à la réponse, pour montrer d'abord ce qui la justifie. */
export function closest(excerpt: string, answer: string): string {
  const target = words(answer)
  const sentences = excerpt.split(/(?<=[.!?])\s+(?=\p{Lu})|\n+/u)
  let best = ''
  let bestScore = 0
  for (const sentence of sentences) {
    const own = words(sentence)
    const score = [...own].filter((word) => target.has(word)).length / Math.sqrt(own.size + 1)
    if (score > bestScore) [best, bestScore] = [sentence, score]
  }
  const start = excerpt.indexOf(best)
  return start > 0 ? `… ${excerpt.slice(start)}` : excerpt
}
