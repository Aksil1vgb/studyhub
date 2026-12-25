import { useState } from 'react'
import { LoadError } from '../../components/Page'
import { duration } from '../../lib/format'
import type { Course, StudyTime, Subject } from '../../lib/types'
import { lastDays, useActivity } from '../activity/activity'
import { SubjectIcon } from '../subjects/appearance'

const sum = (list: StudyTime[]) => list.reduce((total, item) => total + item.seconds, 0)

function dayName(day: string, style: 'short' | 'long') {
  return new Date(`${day}T12:00`).toLocaleDateString('fr-FR', { weekday: style })
}

/** Temps mesuré sur les sept derniers jours. */
export function StudyWeek({ subjects, courses }: { subjects: Subject[]; courses: Course[] }) {
  const [days] = useState(() => lastDays(7, new Date()))
  const activity = useActivity(days[0] ?? '')
  if (activity.isError) return <LoadError error={activity.error} retry={() => void activity.refetch()} />
  if (!activity.data) return null

  const perDay = days.map((day) => ({ day, seconds: sum(activity.data.filter((a) => a.day === day)) }))
  const longest = Math.max(...perDay.map((d) => d.seconds), 1)
  const perSubject = subjects
    .map((subject) => {
      const ids = new Set(courses.filter((c) => c.subjectId === subject.id).map((c) => c.id))
      return { subject, seconds: sum(activity.data.filter((a) => ids.has(a.courseId))) }
    })
    .filter((s) => s.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)

  return (
    <>
      <p>
        <strong className="font-semibold">{duration(sum(activity.data))}</strong> sur les 7 derniers jours
      </p>
      <ol aria-label="Temps par jour" className="mt-5 flex gap-1.5">
        {perDay.map(({ day, seconds }, index) => (
          <li key={day} aria-label={`${dayName(day, 'long')} : ${duration(seconds)}`} className="flex-1 text-center text-xs text-soft">
            <span aria-hidden className="flex h-28 flex-col justify-end border-b border-field">
              {seconds > 0 && <span className="mb-1 whitespace-nowrap text-ink tabular-nums">{duration(seconds)}</span>}
              <span className="mx-auto w-full max-w-7 rounded-t bg-primary" style={{ height: seconds > 0 ? `max(3px, ${(seconds / longest) * 75}%)` : 0 }} />
            </span>
            <span aria-hidden className={`mt-1.5 block ${index === 6 ? 'font-semibold text-ink' : ''}`}>
              {index === 6 ? 'auj.' : dayName(day, 'short')}
            </span>
          </li>
        ))}
      </ol>
      {perSubject.length > 0 && (
        <ul aria-label="Temps par matière" className="mt-6 space-y-2.5">
          {perSubject.map(({ subject, seconds }) => (
            <li key={subject.id} className="flex items-center gap-2.5">
              <SubjectIcon icon={subject.icon} color={subject.color} size={18} />
              <span className="min-w-0 flex-1 truncate">{subject.name}</span>
              <span className="text-soft tabular-nums">{duration(seconds)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-5 text-sm text-soft">
        Mesuré quand un cours ou un document est affiché. Le compteur s’arrête après 5 minutes sans action.
      </p>
    </>
  )
}
