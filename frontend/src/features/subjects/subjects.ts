import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Subject } from '../../lib/types'

/** Tout ce qui décrit l'organisation (matières, chapitres, cours) partage ce préfixe de cache. */
export const organisationKey = ['organisation'] as const
const listKey = (archived: boolean) => [...organisationKey, 'subjects', { archived }] as const

export type SubjectInput = Pick<Subject, 'name' | 'description' | 'color' | 'icon'>

export function useSubjects(archived = false) {
  return useQuery({
    queryKey: listKey(archived),
    queryFn: () => api<Subject[]>('GET', `/subjects?archived=${archived}`),
  })
}

/** Modification de l'organisation : une fois faite, toutes les listes sont relues. */
export function useOrganisationMutation<Input, Output = void>(mutationFn: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => client.invalidateQueries({ queryKey: organisationKey }),
  })
}

export function useSaveSubject(id?: string) {
  return useOrganisationMutation((input: SubjectInput) =>
    id ? api<Subject>('PUT', `/subjects/${id}`, input) : api<Subject>('POST', '/subjects', input),
  )
}

export function useReorderSubjects() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (subjects: Subject[]) => api('PUT', '/subjects/order', { ids: subjects.map((s) => s.id) }),
    // Affiche tout de suite le nouvel ordre ; la relecture rétablit l'ordre réel en cas d'échec.
    onMutate: async (subjects) => {
      await client.cancelQueries({ queryKey: organisationKey })
      client.setQueryData(listKey(false), subjects)
    },
    onSettled: () => client.invalidateQueries({ queryKey: organisationKey }),
  })
}
