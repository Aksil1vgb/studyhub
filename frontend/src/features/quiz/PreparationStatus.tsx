import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { errorMessage } from '../../lib/api'
import { count } from '../../lib/format'
import type { QuizPreparation } from '../../lib/types'
import { isPending, usePreparation, useStopPreparation } from './preparation'

/** Avancement de la préparation de plusieurs cours, puis son bilan. Rien sans préparation. */
export function PreparationStatus() {
  const courses = usePreparation().data ?? []
  const stop = useStopPreparation()
  if (courses.length === 0) return null
  const waiting = courses.filter(isPending)
  const finished = courses.length - waiting.length
  const running = courses.find((c) => c.state === 'RUNNING')
  // Une attente concerne le prochain cours de la file.
  const reason = (running ?? waiting[0])?.message
  const found = courses.reduce((sum, c) => sum + c.found, 0)
  const incomplete = courses.filter((c) => c.state === 'FAILED' || c.state === 'STOPPED' || (c.state === 'DONE' && (c.skipped > 0 || c.found === 0)))
  return (
    <section aria-label="Préparation des QCM" className="mb-8 max-w-3xl space-y-3 rounded-lg bg-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div role="status" className="min-w-0 flex-1 basis-72">
          <p className="font-medium">
            {waiting.length
              ? `Préparation des QCM : ${count(finished, 'cours terminé', 'cours terminés')} sur ${courses.length}, ${count(found, 'question')}.`
              : `Préparation des QCM finie : ${count(found, 'question')} pour ${count(courses.filter((c) => c.found > 0).length, 'cours', 'cours')}.`}
          </p>
          {running && !reason && (
            <p className="text-soft wrap-anywhere">
              En cours : {running.title}
              {running.total > 0 && `, ${running.done} sur ${count(running.total, 'page')}`}.
            </p>
          )}
          {reason && <p className="text-soft">En attente, StudyHub réessaie tout seul. {reason}</p>}
        </div>
        <Button disabled={stop.isPending} onClick={() => stop.mutate(undefined)}>
          {waiting.length ? 'Tout arrêter' : 'Masquer'}
        </Button>
      </div>
      {incomplete.length > 0 && (
        <ul className="space-y-1">
          {incomplete.map((course) => (
            <li key={course.courseId} className="wrap-anywhere">
              <Link to={`/cours/${course.courseId}/qcm`} className="text-primary underline underline-offset-4">
                {course.title}
              </Link>{' '}
              : {problem(course)}
            </li>
          ))}
        </ul>
      )}
      {stop.isError && (
        <p role="alert" className="text-danger">
          {errorMessage(stop.error)}
        </p>
      )}
    </section>
  )
}

function problem({ state, message, skipped, found }: QuizPreparation) {
  if (state === 'FAILED') return message ?? 'la préparation a échoué.'
  if (state === 'STOPPED') return `arrêté, ${count(found, 'question gardée', 'questions gardées')}.`
  if (found === 0) return 'aucune question vérifiée.'
  return `${count(skipped, 'page n’a pas pu être lue', 'pages n’ont pas pu être lues')}.`
}
