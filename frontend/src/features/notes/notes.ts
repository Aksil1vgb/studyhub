import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Note } from '../../lib/types'

export const notesKey = (courseId: string) => ['notes', courseId] as const

export const saveNote = ({ id, title, content, version }: Note) => api<Note>('PUT', `/notes/${id}`, { title, content, version })

export function useNotes(courseId: string) {
  return useQuery({ queryKey: notesKey(courseId), queryFn: () => api<Note[]>('GET', `/courses/${courseId}/notes`) })
}

export function useRecentNotes() {
  // Relu à chaque affichage : une note change souvent.
  return useQuery({ queryKey: ['notes', 'recent'], queryFn: () => api<Note[]>('GET', '/notes/recent') })
}

export function useCreateNote(courseId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api<Note>('POST', `/courses/${courseId}/notes`),
    onSuccess: (note) => client.setQueryData<Note[]>(notesKey(courseId), (list = []) => [...list, note]),
  })
}

export function useDeleteNote({ id, courseId }: Note) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api('DELETE', `/notes/${id}`),
    onSuccess: () => client.setQueryData<Note[]>(notesKey(courseId), (list) => list?.filter((n) => n.id !== id)),
  })
}
