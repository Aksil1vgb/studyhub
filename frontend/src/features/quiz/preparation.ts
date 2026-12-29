import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { QuizCandidate, QuizPreparation } from '../../lib/types'
import { studyKey } from '../study/study'

const key = [...studyKey, 'preparation'] as const
const POLL_MS = 3000

export const isPending = ({ state }: QuizPreparation) => state === 'WAITING' || state === 'RUNNING'

/** File des cours dont les questions se préparent, puis son bilan. */
export function usePreparation() {
  return useQuery({
    queryKey: key,
    queryFn: () => api<QuizPreparation[]>('GET', '/quiz/preparation'),
    refetchInterval: ({ state }) => (state.data?.some(isPending) ? POLL_MS : false),
  })
}

export function useCandidates(subjectId: string) {
  return useQuery({
    queryKey: [...key, subjectId],
    queryFn: () => api<QuizCandidate[]>('GET', `/subjects/${subjectId}/quiz/preparation`),
    // Le nombre de questions a pu changer pendant une préparation.
    refetchOnMount: 'always',
  })
}

function usePreparationMutation<Input>(action: (input: Input) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({ mutationFn: action, onSuccess: () => client.invalidateQueries({ queryKey: key }) })
}

export const usePrepare = () => usePreparationMutation((courseIds: string[]) => api('POST', '/quiz/preparation', { courseIds }))

/** Arrête la préparation, ou efface son bilan. */
export const useStopPreparation = () => usePreparationMutation(() => api('DELETE', '/quiz/preparation'))
