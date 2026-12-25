import { describe, expect, it } from 'vitest'
import type { Course } from '../../lib/types'
import { groupCourses, groupKey, moveCourse, stepCourse } from './grouping'

const course = (id: string, chapterId: string | null): Course => ({ id, subjectId: 's', chapterId, title: id, description: '' })
const groups = groupCourses({
  chapters: [
    { id: 'A', subjectId: 's', title: 'A' },
    { id: 'B', subjectId: 's', title: 'B' },
  ],
  courses: [course('1', 'A'), course('libre', null), course('2', 'A'), course('3', 'A')],
})
const ids = (list: typeof groups) => list.map((g) => g.courses.map((c) => c.id))

describe('groupCourses', () => {
  it('range les cours par chapitre et place les cours sans chapitre en dernier', () => {
    expect(ids(groups)).toEqual([['1', '2', '3'], [], ['libre']])
  })
})

describe('moveCourse', () => {
  it('déplace vers le bas et vers le haut dans un chapitre', () => {
    expect(ids(moveCourse(groups, '1', '3'))[0]).toEqual(['2', '3', '1'])
    expect(ids(moveCourse(groups, '3', '1'))[0]).toEqual(['3', '1', '2'])
  })
  it('déplace dans un chapitre vide', () => {
    expect(ids(moveCourse(groups, '2', groupKey('B')))).toEqual([['1', '3'], ['2'], ['libre']])
  })
  it('insère à la position d’un cours d’un autre chapitre', () => {
    expect(ids(moveCourse(groups, 'libre', '2'))).toEqual([['1', 'libre', '2', '3'], [], []])
  })
  it('ne change rien pour une cible inconnue ou identique', () => {
    expect(moveCourse(groups, '1', 'inconnu')).toBe(groups)
    expect(moveCourse(groups, '1', '1')).toBe(groups)
    expect(moveCourse(groups, '1', groupKey('A'))).toBe(groups)
  })
})

describe('stepCourse', () => {
  const step = (id: string, by: 1 | -1) => {
    const next = stepCourse(groups, id, by)
    return next && ids(next)
  }
  it('échange avec le voisin', () => {
    expect(step('2', -1)).toEqual([['2', '1', '3'], [], ['libre']])
    expect(step('2', 1)).toEqual([['1', '3', '2'], [], ['libre']])
  })
  it('passe au chapitre voisin, même vide', () => {
    expect(step('3', 1)).toEqual([['1', '2'], ['3'], ['libre']])
    expect(step('libre', -1)).toEqual([['1', '2', '3'], ['libre'], []])
  })
  it('s’arrête aux extrémités', () => {
    expect(step('1', -1)).toBeNull()
    expect(step('libre', 1)).toBeNull()
  })
})
