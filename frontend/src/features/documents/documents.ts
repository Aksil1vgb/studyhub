import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { api, apiText } from '../../lib/api'
import { count, fileSize, searchable } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { CourseDocument, DocumentRole } from '../../lib/types'
import { organisationKey, useOrganisationMutation } from '../subjects/subjects'

/** Dans l'ordre d'affichage. `group` est le titre d'une liste de documents de ce rôle. */
export const documentRoles: { value: DocumentRole; label: string; group: string }[] = [
  { value: 'COURS', label: 'Cours', group: 'Cours' },
  { value: 'TD', label: 'TD', group: 'TD' },
  { value: 'TP', label: 'TP', group: 'TP' },
  { value: 'CORRECTION', label: 'Correction', group: 'Corrections' },
  { value: 'ANNALE', label: 'Annale', group: 'Annales' },
  { value: 'ANNEXE', label: 'Annexe', group: 'Annexes' },
]

export const acceptedFiles = '.pdf,.docx,.pptx,.txt,.md,.markdown'

// Les documents suivent le sort de leur cours : ils sont relus avec l'organisation.
const documentsKey = [...organisationKey, 'documents'] as const

export type DocumentInput = Pick<CourseDocument, 'title' | 'role' | 'courseId'>

export function useDocuments(courseId: string) {
  return useQuery({
    queryKey: [...documentsKey, 'course', courseId],
    queryFn: () => api<CourseDocument[]>('GET', `/courses/${courseId}/documents`),
  })
}

export function useDocument(id: string) {
  return useQuery({ queryKey: [...documentsKey, id], queryFn: () => api<CourseDocument>('GET', `/documents/${id}`) })
}

const recentKey = [...documentsKey, 'recent'] as const

export function useRecentDocuments() {
  return useQuery({ queryKey: recentKey, queryFn: () => api<CourseDocument[]>('GET', '/documents/recent') })
}

/** Note l'ouverture du document, puis la page atteinte. Renvoie la fonction à appeler à chaque changement de page. */
export function useReadingLog({ id, lastPage }: CourseDocument): (page: number) => void {
  const client = useQueryClient()
  const page = useRef(lastPage ?? 1)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const save = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    const reached = page.current
    api('PUT', `/documents/${id}/reading`, { page: reached }).then(
      () => {
        client.setQueryData<CourseDocument>([...documentsKey, id], (d) => d && { ...d, lastPage: reached })
        void client.invalidateQueries({ queryKey: recentKey })
      },
      // Ne pas retrouver la bonne page n'est pas une erreur à afficher.
      () => undefined,
    )
  }, [client, id])

  useEffect(() => {
    save()
    return () => {
      if (timer.current) save()
    }
  }, [save])

  return useCallback(
    (reached) => {
      if (reached === page.current) return
      page.current = reached
      clearTimeout(timer.current)
      timer.current = setTimeout(save, 800)
    },
    [save],
  )
}

/** Nombre de documents par cours. Un cours absent n'en a aucun. */
export function useDocumentCounts() {
  return useQuery({
    queryKey: [...documentsKey, 'counts'],
    queryFn: () => api<Partial<Record<string, number>>>('GET', '/documents/counts'),
  })
}

export function useDocumentText(id: string) {
  // Le fichier d'un document ne change pas.
  return useQuery({ queryKey: ['document-text', id], queryFn: () => apiText(`/documents/${id}/text`), staleTime: Infinity })
}

export function useSaveDocument(id: string) {
  return useOrganisationMutation((input: DocumentInput) => api<CourseDocument>('PUT', `/documents/${id}`, input))
}

export function uploadDocument(courseId: string, file: File, role: DocumentRole): Promise<CourseDocument> {
  const form = new FormData()
  form.append('role', role)
  form.append('file', file)
  return api<CourseDocument>('POST', `/courses/${courseId}/documents`, form)
}

export const fileUrl = (id: string) => `/api/documents/${id}/file`

/** PDF à afficher : l'original, ou la conversion d'un DOCX ou d'un PPTX. */
export const pdfUrl = (id: string) => (phone ? `/fichiers/${id}` : `/api/documents/${id}/pdf`)

/** Sur le téléphone, un DOCX ou un PPTX s'affiche en texte seul : sa conversion en PDF reste sur l'ordinateur. */
export const isText = ({ format }: CourseDocument) => format === 'TXT' || format === 'MARKDOWN' || (phone && format !== 'PDF')

export function download(id: string) {
  window.location.assign(`${fileUrl(id)}?download=true`)
}

/** Par exemple « PDF, 24 pages, 1,2 Mo ». */
export function describeDocument({ format, pageCount, sizeBytes }: CourseDocument): string {
  const name = format === 'MARKDOWN' ? 'Markdown' : format
  return [name, pageCount !== null && count(pageCount, 'page'), fileSize(sizeBytes)].filter(Boolean).join(', ')
}

/** Rôle proposé d'après le nom du fichier. L'utilisateur le confirme ou le change avant l'import. */
export function guessRole(fileName: string): DocumentRole {
  const words = searchable(fileName).split(/[^a-z]+/)
  const has = (pattern: RegExp) => words.some((word) => pattern.test(word))
  if (has(/^(corr|solution)/)) return 'CORRECTION'
  if (has(/^(annales?|exam(en)?s?|partiels?|ds|cc)$/)) return 'ANNALE'
  if (has(/^tps?$/)) return 'TP'
  if (has(/^tds?$/)) return 'TD'
  if (has(/^annexes?$/)) return 'ANNEXE'
  return 'COURS'
}
