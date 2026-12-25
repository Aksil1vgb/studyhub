import type { Course, Outline } from '../../lib/types'

/** Cours d'un chapitre. `chapterId` nul : cours sans chapitre. */
export interface Group {
  chapterId: string | null
  title: string
  courses: Course[]
}

export const groupKey = (chapterId: string | null) => `groupe:${chapterId ?? 'aucun'}`

/** Chapitres dans l'ordre, puis les cours sans chapitre en dernier. */
export function groupCourses({ chapters, courses }: Pick<Outline, 'chapters' | 'courses'>): Group[] {
  return [
    ...chapters.map((c) => ({ chapterId: c.id, title: c.title, courses: courses.filter((x) => x.chapterId === c.id) })),
    { chapterId: null, title: 'Sans chapitre', courses: courses.filter((x) => x.chapterId === null) },
  ]
}

/**
 * Place un cours à la position d'un autre cours, ou à la fin d'un groupe si `target` désigne un groupe.
 * Renvoie le même tableau si rien ne change.
 */
export function moveCourse(groups: Group[], courseId: string, target: string): Group[] {
  if (courseId === target) return groups
  const from = groups.findIndex((g) => g.courses.some((c) => c.id === courseId))
  const to = groups.findIndex((g) => groupKey(g.chapterId) === target || g.courses.some((c) => c.id === target))
  const source = groups[from]
  const destination = groups[to]
  const course = source?.courses.find((c) => c.id === courseId)
  if (!source || !destination || !course) return groups

  const targetIndex = destination.courses.findIndex((c) => c.id === target)
  if (from === to && targetIndex === -1) return groups
  const without = destination.courses.filter((c) => c.id !== courseId)
  const index = targetIndex === -1 ? without.length : targetIndex
  const inserted = [...without.slice(0, index), course, ...without.slice(index)]
  return groups.map((group, i) => {
    if (i === to) return { ...group, courses: inserted }
    if (i === from) return { ...group, courses: group.courses.filter((c) => c.id !== courseId) }
    return group
  })
}

/**
 * Monte (-1) ou descend (1) un cours d'un cran. Au bord d'un chapitre, il passe dans le chapitre voisin.
 * Renvoie null si le cours est déjà à l'extrémité.
 */
export function stepCourse(groups: Group[], courseId: string, step: 1 | -1): Group[] | null {
  const from = groups.findIndex((g) => g.courses.some((c) => c.id === courseId))
  const group = groups[from]
  if (!group) return null
  const neighbour = group.courses[group.courses.findIndex((c) => c.id === courseId) + step]
  if (neighbour) return moveCourse(groups, courseId, neighbour.id)
  const next = groups[from + step]
  if (!next) return null
  const first = next.courses[0]
  return moveCourse(groups, courseId, step === 1 && first ? first.id : groupKey(next.chapterId))
}
