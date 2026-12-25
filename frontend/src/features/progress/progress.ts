import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { count, decimal } from '../../lib/format'
import type { CourseProgress, CourseStatus, Progress, Skill, Standing } from '../../lib/types'
import { levels } from '../quiz/quiz'
import { studyKey } from '../study/study'

const zone = () => encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)

/** Tous les cours, ou un seul. */
export function useProgress(courseId?: string) {
  return useQuery({
    queryKey: [...studyKey, 'progress', courseId ?? 'all'],
    queryFn: () => api<Progress>('GET', `${courseId ? `/courses/${courseId}` : ''}/progress?zone=${zone()}`),
  })
}

/** Dans l'ordre d'affichage. `color` complète le texte, sans jamais le remplacer. */
export const statuses: { value: CourseStatus; label: string; color: string }[] = [
  { value: 'MASTERED', label: 'Maîtrisé', color: 'bg-success' },
  { value: 'CONSOLIDATING', label: 'En consolidation', color: 'bg-primary' },
  { value: 'TO_REVIEW', label: 'À réviser', color: 'bg-margin' },
  { value: 'IN_PROGRESS', label: 'En cours', color: 'bg-field' },
  { value: 'NOT_STARTED', label: 'Non commencé', color: 'bg-line' },
]
export const statusLabel = (status: CourseStatus) => statuses.find((s) => s.value === status)?.label ?? status

/** Par exemple « 2 maîtrisé, 1 à réviser ». */
export const statusCounts = (courses: CourseProgress[]) =>
  statuses
    .map(({ value, label }) => ({ label, n: courses.filter((c) => c.standing.status === value).length }))
    .filter(({ n }) => n > 0)
    .map(({ label, n }) => `${n} ${label.toLowerCase()}`)
    .join(', ')

export const skills: { value: Skill; label: string }[] = [...levels, { value: 'EXERCISE', label: 'Exercices' }]
export const skillLabel = (skill: Skill) => skills.find((s) => s.value === skill)?.label ?? skill

export const percent = (points: number, total: number) => `${Math.round((100 * points) / total)}\u00a0%`

/** Points et réponses d'un niveau, tous cours confondus. */
export function skillTotal(courses: CourseProgress[], skill: Skill) {
  return courses.reduce(
    (total, course) => {
      const score = course.skills[skill]
      return score ? { points: total.points + score.points, answers: total.answers + score.answers } : total
    },
    { points: 0, answers: 0 },
  )
}

export interface Condition {
  met: boolean
  text: string
  fact: string
}

/** Tout ce qui est demandé pour « Maîtrisé », avec où en est la personne. Mêmes seuils que `Standing` côté serveur. */
export function conditions({ answers, recentAnswers, recentPoints, practised, spacedDays, lateCards, lastTraining, reasons }: Standing): Condition[] {
  return [
    { met: answers >= 20, text: 'Au moins 20 réponses évaluées', fact: count(answers, 'réponse') },
    {
      met: recentAnswers > 0 && recentPoints >= 0.85 * recentAnswers,
      text: 'Au moins 85\u00a0% de réussite sur les 20 dernières réponses',
      fact: recentAnswers ? `${decimal(recentPoints)} sur ${recentAnswers}, soit ${percent(recentPoints, recentAnswers)}` : 'aucune réponse',
    },
    { met: practised, text: 'Un exercice réussi, ou un examen à la moyenne', fact: practised ? 'fait' : 'pas encore' },
    {
      met: spacedDays !== null && spacedDays >= 7,
      text: 'Des bonnes réponses espacées d’au moins 7 jours',
      fact: spacedDays === null ? 'aucune bonne réponse' : count(spacedDays, 'jour'),
    },
    { met: lateCards === 0, text: 'Aucune carte en retard de plus de 7 jours', fact: lateCards ? count(lateCards, 'carte') : 'aucune' },
    { met: lastTraining !== null && !reasons.includes('LONG_AGO'), text: 'Un entraînement dans les 30 derniers jours', fact: lastTraining ? '' : 'aucun' },
  ]
}

export function reasonText({ reasons, recentPoints, recentAnswers, lateCards }: Standing): string {
  return reasons
    .map(
      (reason) =>
        ({
          LOW_SUCCESS: `moins de 60\u00a0% de réussite (${percent(recentPoints, recentAnswers)})`,
          LATE_CARDS: `${count(lateCards, 'carte')} en retard de plus de 7 jours`,
          LONG_AGO: 'aucun entraînement depuis plus de 30 jours',
        })[reason],
    )
    .join(', ')
}
