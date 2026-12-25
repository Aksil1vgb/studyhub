import { Link } from 'react-router'
import { count, duration } from '../../lib/format'
import type { CourseProgress, Progress, RepeatedMiss } from '../../lib/types'
import { percent, skillLabel, skills, skillTotal, statuses } from './progress'
import { Rate } from './Rate'

export function Rules() {
  return (
    <details className="max-w-prose">
      <summary className="w-fit cursor-pointer rounded-md text-primary underline underline-offset-4">Comment le statut est-il calculé ?</summary>
      <div className="mt-3 space-y-2">
        <p>Il dépend seulement de tes réponses évaluées (QCM, exercices, examens) et de tes révisions. Lire un cours ne suffit pas.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Non commencé : aucune activité enregistrée.</li>
          <li>En cours : moins de 20 réponses évaluées.</li>
          <li>
            À réviser : moins de 60&nbsp;% de réussite sur les 20 dernières réponses, des cartes en retard de plus de 7 jours, ou aucun entraînement depuis plus de
            30 jours.
          </li>
          <li>
            Maîtrisé : au moins 85&nbsp;% sur les 20 dernières réponses, un exercice réussi ou un examen à la moyenne, et des bonnes réponses espacées d’au moins 7
            jours.
          </li>
          <li>En consolidation : tous les autres cas.</li>
        </ul>
      </div>
    </details>
  )
}

/** Répartition des cours par statut. Les nombres sont toujours écrits à côté. */
export function StatusBar({ courses, large }: { courses: CourseProgress[]; large?: boolean }) {
  return (
    <div aria-hidden className={`flex gap-0.5 overflow-hidden rounded-full ${large ? 'h-3' : 'h-1.5'}`}>
      {statuses.map(({ value, color }) => {
        const n = courses.filter((c) => c.standing.status === value).length
        return n > 0 && <span key={value} className={color} style={{ flexGrow: n }} />
      })}
    </div>
  )
}

/** Réussite depuis le début, par niveau de QCM et pour les exercices. */
export function Skills({ courses }: { courses: CourseProgress[] }) {
  const totals = skills.map(({ value, label }) => ({ value, label, ...skillTotal(courses, value) })).filter((s) => s.answers > 0)
  if (totals.length === 0) return <p className="text-soft">Aucune réponse évaluée pour le moment.</p>
  return (
    <ul className="space-y-3">
      {totals.map(({ value, label, points, answers }) => (
        <Rate key={value} label={label} points={points} total={answers} unit={answers < 2 ? 'réponse' : 'réponses'} />
      ))}
    </ul>
  )
}

const shortDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })

export function Weeks({ weeks }: { weeks: Progress['weeks'] }) {
  const longest = Math.max(1, ...weeks.map((w) => w.seconds))
  return (
    <table className="w-full text-left tabular-nums">
      <thead className="text-sm text-soft">
        <tr className="border-b border-line">
          <th className="py-2 pr-3 font-normal">Semaine du</th>
          <th className="w-2/5 py-2 pr-3 font-normal">Temps</th>
          <th className="py-2 pr-3 text-right font-normal">Réponses</th>
          <th className="py-2 text-right font-normal">Réussite</th>
        </tr>
      </thead>
      <tbody>
        {weeks.map(({ start, seconds, answers, points }) => (
          <tr key={start} className="border-b border-line">
            <th className="py-2 pr-3 font-normal whitespace-nowrap">{shortDay(start)}</th>
            <td className="py-2 pr-3">
              <span className="whitespace-nowrap">{duration(seconds)}</span>
              <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-primary" style={{ width: seconds ? `max(3px, ${(100 * seconds) / longest}%)` : 0 }} />
            </td>
            <td className="py-2 pr-3 text-right">{answers}</td>
            <td className="py-2 text-right">{answers ? percent(points, answers) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** `courseTitle` : absent sur la page d'un cours. */
export function Misses({ misses, courseTitle }: { misses: RepeatedMiss[]; courseTitle?: (id: string) => string | undefined }) {
  return (
    <ul className="divide-y divide-line">
      {misses.map(({ itemId, courseId, skill, title, times }) => (
        <li key={itemId}>
          <Link
            to={skill === 'EXERCISE' ? `/exercices/${itemId}` : `/cours/${courseId}/qcm`}
            className="group -mx-2 block rounded-md px-2 py-2.5 hover:bg-panel"
          >
            <span className="line-clamp-2 font-medium wrap-anywhere underline-offset-4 group-hover:underline">{title}</span>
            <span className="block text-sm text-soft">
              {[count(times, 'échec', 'échecs') + ' de suite', skillLabel(skill).toLowerCase(), courseTitle?.(courseId)].filter(Boolean).join(', ')}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Cartes prévues par jour, retards compris dans le premier. */
export function Planning({ planned, courseTitle }: { planned: Progress['planned']; courseTitle?: (id: string) => string | undefined }) {
  const days = [...new Set(planned.map((p) => p.day))]
  if (days.length === 0) return <p className="text-soft">Aucune carte à revoir dans les 7 prochains jours.</p>
  return (
    <ol className="divide-y divide-line">
      {days.map((day) => {
        const cards = planned.filter((p) => p.day === day)
        const total = cards.reduce((sum, p) => sum + p.cards, 0)
        return (
          <li key={day} className="py-2.5">
            <p className="flex justify-between gap-4">
              <span className="font-medium first-letter:uppercase">
                {new Date(`${day}T12:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
              </span>
              <span className="tabular-nums">{count(total, 'carte')}</span>
            </p>
            {courseTitle && (
              <p className="text-sm text-soft">
                {cards
                  .slice(0, 3)
                  .map((p) => courseTitle(p.courseId))
                  .join(', ')}
                {cards.length > 3 && ` et ${count(cards.length - 3, 'autre cours', 'autres cours')}`}
              </p>
            )}
          </li>
        )
      })}
    </ol>
  )
}
