import { Check, Circle } from 'lucide-react'
import { LoadError, Loading } from '../../components/Page'
import { count, duration, longDay } from '../../lib/format'
import { Misses, Planning, Rules, Skills, Weeks } from './parts'
import { conditions, reasonText, statusLabel, useProgress } from './progress'

/** Onglet « Progression » d'un cours. */
export function ProgressView({ courseId }: { courseId: string }) {
  const progress = useProgress(courseId)
  if (progress.isPending) return <Loading />
  if (progress.isError) return <LoadError error={progress.error} retry={() => void progress.refetch()} />
  const [course] = progress.data.courses
  if (!course) return null
  const { standing, seconds, cards } = course
  const { weeks, misses, planned } = progress.data
  return (
    <div className="max-w-3xl space-y-12">
      <section aria-labelledby="statut" className="space-y-5">
        <div>
          <h2 id="statut" className="text-2xl font-semibold">
            {statusLabel(standing.status)}
          </h2>
          {standing.reasons.length > 0 && <p className="mt-1">Raison : {reasonText(standing)}.</p>}
          <p className="mt-1 text-soft">
            {duration(seconds)} de travail mesuré
            {standing.lastTraining && `, dernier entraînement le ${longDay(standing.lastTraining)}`}
          </p>
        </div>
        <div>
          <h3 className="mb-2 font-medium">{standing.status === 'MASTERED' ? 'Conditions remplies' : 'Pour atteindre « Maîtrisé »'}</h3>
          <ul className="space-y-2">
            {conditions(standing).map(({ met, text, fact }) => (
              <li key={text} className="flex gap-3">
                {met ? (
                  <Check size={20} aria-label="Rempli" className="mt-0.5 shrink-0 text-success" />
                ) : (
                  <Circle size={20} aria-label="Pas encore" className="mt-0.5 shrink-0 text-soft" />
                )}
                <span>
                  {text}
                  {fact && <span className="block text-sm text-soft">{fact.charAt(0).toUpperCase() + fact.slice(1)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <Rules />
      </section>
      <div className="grid gap-x-12 gap-y-12 sm:grid-cols-2">
        <section aria-labelledby="reussite">
          <h2 id="reussite" className="mb-3 text-xl font-semibold">
            Réussite par niveau
          </h2>
          <Skills courses={[course]} />
        </section>
        <section aria-labelledby="planning">
          <h2 id="planning" className="mb-1 text-xl font-semibold">
            Révisions prévues
          </h2>
          {cards && (
            <p className="mb-1 text-soft">
              {count(cards.cards, 'carte gardée', 'cartes gardées')}, dont {cards.fresh} jamais {cards.fresh < 2 ? 'révisée' : 'révisées'}
            </p>
          )}
          <Planning planned={planned} />
        </section>
      </div>
      {misses.length > 0 && (
        <section aria-labelledby="erreurs">
          <h2 id="erreurs" className="mb-1 text-xl font-semibold">
            Erreurs répétées
          </h2>
          <Misses misses={misses} />
        </section>
      )}
      <section aria-labelledby="semaines">
        <h2 id="semaines" className="mb-2 text-xl font-semibold">
          8 dernières semaines
        </h2>
        <Weeks weeks={weeks} />
      </section>
    </div>
  )
}
