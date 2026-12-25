import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { BackgroundJob, Visual, VisualConfig } from '../../lib/types'
import { studyKey, useMaterial, useStudyMutation } from '../study/study'

export type Kind = VisualConfig['kind']

export const kinds: { value: Kind; label: string }[] = [
  { value: 'AUTOMATON', label: 'Automate' },
  { value: 'REGEX', label: 'Expression régulière' },
  { value: 'GRAMMAR', label: 'Grammaire' },
  { value: 'GRAPH', label: 'Graphe' },
  { value: 'SCHEDULING', label: 'Ordonnancement de processus' },
  { value: 'PAGING', label: 'Remplacement de pages' },
  { value: 'SEGMENTATION', label: 'Segmentation de la mémoire' },
  { value: 'FUNCTION', label: 'Courbe de fonction' },
  { value: 'GEOMETRY', label: 'Figure de géométrie' },
  { value: 'DIAGRAM', label: 'Schéma de notions' },
  { value: 'VIDEO', label: 'Lien vers une vidéo' },
]
export const kindLabel = (kind: Kind) => kinds.find((k) => k.value === kind)?.label ?? kind

export interface VisualList {
  visuals: Visual[]
  writing: BackgroundJob | null
}

export const useVisuals = (courseId: string) => useMaterial<VisualList>(courseId, 'visuals')

export function useVisual(id: string) {
  return useQuery({ queryKey: [...studyKey, 'visual', id], queryFn: () => api<Visual>('GET', `/visuals/${id}`) })
}

export interface VisualInput {
  title: string
  note: string
  config: VisualConfig
}

/** Sans `id`, ajoute un visuel. */
export function useSaveVisual(courseId: string, id?: string) {
  return useStudyMutation((input: VisualInput) =>
    id ? api<Visual>('PUT', `/visuals/${id}`, input) : api<Visual>('POST', `/courses/${courseId}/visuals`, input),
  )
}

export function useDiscardVisual() {
  return useStudyMutation(({ id, discarded }: { id: string; discarded: boolean }) => api('PUT', `/visuals/${id}/discarded`, { discarded }))
}

export function useDeleteVisual() {
  return useStudyMutation((id: string) => api('DELETE', `/visuals/${id}`))
}
