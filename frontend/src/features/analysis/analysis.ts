import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { count } from '../../lib/format'
import type { Analysis, AnalysisDetails, DocumentSection, ExtractedItem, ItemType, PageText } from '../../lib/types'
import { organisationKey } from '../subjects/subjects'

// Avec l'organisation : importer, déplacer ou supprimer un document relit aussi les analyses.
export const analysisKey = [...organisationKey, 'analysis'] as const
const detailsKey = (id: string) => [...analysisKey, id] as const
const pageKey = (id: string, page: number) => [...detailsKey(id), 'page', page] as const

const POLL_MS = 1500

/** Recolle, pour l'affichage seulement, les lignes coupées par la largeur de la page. */
export const reflow = (text: string) => text.replace(/([^\n]{60,})\n(?=\p{Ll})/gu, '$1 ')

export const isWaiting = ({ state }: Analysis) => state === 'PENDING' || state === 'RUNNING'

/** État de tous les documents, relu tant qu'une analyse est en cours. */
export function useAnalyses() {
  return useQuery({
    queryKey: [...analysisKey, 'list'],
    queryFn: () => api<Analysis[]>('GET', '/analyses'),
    refetchInterval: ({ state }) => (state.data?.some(isWaiting) ? POLL_MS : false),
  })
}

export function useAnalysis(id: string) {
  return useQuery({
    queryKey: detailsKey(id),
    queryFn: () => api<AnalysisDetails>('GET', `/documents/${id}/analysis`),
    refetchInterval: ({ state }) => (state.data && (isWaiting(state.data.analysis) || state.data.search?.running) ? POLL_MS : false),
  })
}

export function usePageText(id: string, page: number) {
  return useQuery({ queryKey: pageKey(id, page), queryFn: () => api<PageText>('GET', `/documents/${id}/analysis/pages/${page}`) })
}

/** Modification qui relit ensuite toute l'analyse. */
function useAnalysisMutation<Input, Output>(action: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({ mutationFn: action, onSuccess: () => client.invalidateQueries({ queryKey: analysisKey }) })
}

export function useSavePage(id: string, page: number) {
  return useAnalysisMutation((content: string) => api<PageText>('PUT', `/documents/${id}/analysis/pages/${page}`, { content }))
}

export function useSaveOutline(id: string) {
  return useAnalysisMutation((sections: DocumentSection[]) =>
    api<DocumentSection[]>('PUT', `/documents/${id}/analysis/sections`, { sections }),
  )
}

export interface ItemInput {
  type: ItemType
  title: string
  content: string
  page: number
  status?: ExtractedItem['status']
}

/** Sans `itemId`, ajoute un passage. */
export function useSaveItem(id: string, itemId?: string) {
  return useAnalysisMutation((input: ItemInput) =>
    itemId
      ? api<ExtractedItem>('PUT', `/documents/${id}/analysis/items/${itemId}`, input)
      : api<ExtractedItem>('POST', `/documents/${id}/analysis/items`, input),
  )
}

export function useDeleteItem(id: string) {
  return useAnalysisMutation((itemId: string) => api('DELETE', `/documents/${id}/analysis/items/${itemId}`))
}

export function useAnalysisAction(id: string, action: 'validate' | 'restart' | 'search' | 'search/stop') {
  return useAnalysisMutation(() => api('POST', `/documents/${id}/analysis/${action}`))
}

export function useValidateCourse(courseId: string) {
  return useAnalysisMutation(() => api<{ documents: number }>('POST', `/courses/${courseId}/analyses/validate`))
}

export const itemTypes: { value: ItemType; label: string }[] = [
  { value: 'DEFINITION', label: 'Définition' },
  { value: 'PROPERTY', label: 'Propriété' },
  { value: 'THEOREM', label: 'Théorème' },
  { value: 'METHOD', label: 'Méthode' },
  { value: 'EXAMPLE', label: 'Exemple' },
  { value: 'EXERCISE', label: 'Exercice' },
]

/** Où en est la lecture, en une courte phrase. */
export function progressText({ state, step, done, total }: Analysis): string {
  if (state !== 'RUNNING') return 'En attente d’analyse'
  if (step === 'CONVERSION') return 'Conversion en PDF…'
  if (step === 'OCR') return `Lecture des pages scannées, ${done + 1} sur ${total}`
  return 'Lecture du texte…'
}

/** Ce qui a été trouvé : uniquement des nombres constatés, aucune note de qualité. */
export function summary({ analysis, sections, items }: AnalysisDetails): string {
  const chapters = sections.filter((s) => s.level === 1).length
  return [
    count(analysis.pageCount, 'page'),
    analysis.ocrPages > 0 && count(analysis.ocrPages, 'page scannée', 'pages scannées'),
    analysis.emptyPages > 0 && count(analysis.emptyPages, 'page sans texte', 'pages sans texte'),
    chapters > 0 && count(chapters, 'partie principale', 'parties principales'),
    count(items.filter((i) => i.status !== 'REJECTED').length, 'passage repéré', 'passages repérés'),
  ]
    .filter(Boolean)
    .join(', ')
}
