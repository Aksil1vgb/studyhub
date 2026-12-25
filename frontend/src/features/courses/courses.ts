import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Course, Outline } from '../../lib/types'
import { organisationKey, useOrganisationMutation } from '../subjects/subjects'
import type { Group } from './grouping'

const outlineKey = (subjectId: string) => [...organisationKey, 'outline', subjectId] as const

export type CourseInput = Pick<Course, 'title' | 'description' | 'chapterId'>

export function useOutline(subjectId: string) {
  return useQuery({ queryKey: outlineKey(subjectId), queryFn: () => api<Outline>('GET', `/subjects/${subjectId}/outline`) })
}

export function useCourses() {
  return useQuery({ queryKey: [...organisationKey, 'courses'], queryFn: () => api<Course[]>('GET', '/courses') })
}

export function useCourse(id: string) {
  return useQuery({ queryKey: [...organisationKey, 'course', id], queryFn: () => api<Course>('GET', `/courses/${id}`) })
}

export function useSaveCourse(subjectId: string, id?: string) {
  return useOrganisationMutation((input: CourseInput) =>
    id ? api<Course>('PUT', `/courses/${id}`, input) : api<Course>('POST', `/subjects/${subjectId}/courses`, input),
  )
}

export function useArrangeCourses(subjectId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (groups: Group[]) =>
      api('PUT', `/subjects/${subjectId}/courses/arrangement`, {
        groups: groups.map((g) => ({ chapterId: g.chapterId, courseIds: g.courses.map((c) => c.id) })),
      }),
    onMutate: async (groups) => {
      await client.cancelQueries({ queryKey: organisationKey })
      client.setQueryData<Outline>(
        outlineKey(subjectId),
        (outline) =>
          outline && { ...outline, courses: groups.flatMap((g) => g.courses.map((c) => ({ ...c, chapterId: g.chapterId }))) },
      )
    },
    onSettled: () => client.invalidateQueries({ queryKey: organisationKey }),
  })
}
