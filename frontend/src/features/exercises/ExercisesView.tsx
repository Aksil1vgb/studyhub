import { Calculator, FileSearch, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import { SelectField } from '../../components/Field'
import { LoadError, Loading } from '../../components/Page'
import { count, dateTime } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { ExerciseLine } from '../../lib/types'
import { DocumentsDialog } from '../study/DocumentsDialog'
import { WriteButton, WritingDialog, WritingProgress } from '../study/Writing'
import { ComputedDialog } from './ComputedDialog'
import { ExerciseDialog } from './ExerciseDialog'
import { correctionLabel, difficultyLabel, resultLabel, useCollect, useExercises, type ExerciseList } from './exercises'

const filters = [
  { value: 'all', label: 'Tous', keep: () => true },
  { value: 'new', label: 'Jamais terminés', keep: (e: ExerciseLine) => !e.lastResult },
  { value: 'again', label: 'À refaire', keep: (e: ExerciseLine) => e.lastResult === 'PARTLY' || e.lastResult === 'FAILED' },
  { value: 'done', label: 'Réussis', keep: (e: ExerciseLine) => e.lastResult === 'SOLVED' },
]

export function ExercisesView({ courseId }: { courseId: string }) {
  const exercises = useExercises(courseId)
  if (exercises.isPending) return <Loading />
  if (exercises.isError) return <LoadError error={exercises.error} retry={() => void exercises.refetch()} />
  return <Content courseId={courseId} {...exercises.data} />
}

function Content({ courseId, exercises, writing }: { courseId: string } & ExerciseList) {
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'collect' | 'write' | 'compute' | 'add' | null>(null)
  const [showDiscarded, setShowDiscarded] = useState(false)
  const [filter, setFilter] = useState('all')
  const collect = useCollect(courseId)
  const close = () => setDialog(null)
  const kept = exercises.filter((e) => !e.discarded)
  const discarded = exercises.filter((e) => e.discarded)
  const shown = kept.filter(filters.find((f) => f.value === filter)?.keep ?? (() => true))

  return (
    <div className="max-w-3xl">
      {!phone && (
        <div className="mb-6 flex flex-wrap gap-2">
          <Button variant={kept.length ? 'secondary' : 'primary'} onClick={() => setDialog('collect')}>
            <FileSearch size={18} aria-hidden /> Récupérer mes exercices
          </Button>
          <WriteButton label="Inventer des exercices" primary={false} disabled={writing?.running ?? false} onClick={() => setDialog('write')} />
          <Button onClick={() => setDialog('compute')}>
            <Calculator size={18} aria-hidden /> Exercice calculé
          </Button>
          <Button onClick={() => setDialog('add')}>
            <Plus size={18} aria-hidden /> Nouvel exercice
          </Button>
        </div>
      )}
      {collect.data && (
        <p role="status" className="mb-6 max-w-prose rounded-lg bg-panel p-4">
          {collect.data.added || collect.data.corrections
            ? `${count(collect.data.added, 'énoncé ajouté', 'énoncés ajoutés')}, ${count(collect.data.corrections, 'correction retrouvée', 'corrections retrouvées')}.`
            : 'Aucun nouvel énoncé. StudyHub récupère les passages de type « Exercice » que tu as validés à la relecture du document : tu peux y ajouter ceux qui manquent.'}
        </p>
      )}
      <WritingProgress courseId={courseId} material="exercises" job={writing} />
      {kept.length === 0 ? (
        !writing?.running && (
          <p className="max-w-prose text-soft">
            Ce cours n’a pas encore d’exercices. {phone ? 'Prépare-les sur l’ordinateur, puis mets tes cours à jour.' : 'StudyHub peut récupérer ceux de tes TD et annales, mot pour mot, avec la correction de l’enseignant si tu l’as importée.'}
          </p>
        )
      ) : (
        <>
          <div className="mb-2 max-w-60">
            <SelectField label="Afficher" value={filter} onChange={(event) => setFilter(event.target.value)}>
              {filters.map(({ value, label, keep }) => (
                <option key={value} value={value}>
                  {label} ({kept.filter(keep).length})
                </option>
              ))}
            </SelectField>
          </div>
          {shown.length ? <Lines exercises={shown} /> : <p className="py-3 text-soft">Aucun exercice ici.</p>}
        </>
      )}
      {discarded.length > 0 && (
        <section aria-label="Exercices écartés" className="mt-10">
          <Button variant="quiet" className="-ml-3.5" aria-expanded={showDiscarded} onClick={() => setShowDiscarded(!showDiscarded)}>
            {showDiscarded ? 'Masquer' : 'Voir'} les exercices écartés ({discarded.length})
          </Button>
          {showDiscarded && <Lines exercises={discarded} />}
        </section>
      )}
      {dialog === 'collect' && (
        <DocumentsDialog
          courseId={courseId}
          title="Récupérer mes exercices"
          roles={['TD', 'TP', 'ANNALE']}
          hidden={['CORRECTION']}
          pending={collect.isPending}
          error={collect.error}
          onClose={close}
          onSubmit={(documentIds) => collect.mutate(documentIds, { onSuccess: close })}
          before={
            <p>
              Les énoncés sont recopiés sans IA et sans changement. StudyHub cherche leur correction dans le même document, ou dans le document de correction du même nom, par exemple
              « TD2 » et « TD2 corrigé ».
            </p>
          }
        />
      )}
      {dialog === 'write' && <WritingDialog courseId={courseId} material="exercises" again={kept.length > 0} onClose={close} />}
      {dialog === 'compute' && <ComputedDialog courseId={courseId} onClose={close} onSaved={(id) => void navigate(`/exercices/${id}`)} />}
      {dialog === 'add' && <ExerciseDialog courseId={courseId} onClose={close} onSaved={(id) => void navigate(`/exercices/${id}`)} />}
    </div>
  )
}

function Lines({ exercises }: { exercises: ExerciseLine[] }) {
  return (
    <ul className="divide-y divide-line">
      {exercises.map((exercise) => (
        <li key={exercise.id}>
          <Link to={`/exercices/${exercise.id}`} className="group flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-md py-3">
            <span className="min-w-0 flex-1 basis-72">
              <span className="block font-medium wrap-anywhere underline-offset-4 group-hover:underline">{exercise.title}</span>
              <span className="block text-sm text-soft wrap-anywhere">{details(exercise)}</span>
            </span>
            <span className="text-sm">
              {exercise.started ? 'En cours' : exercise.lastResult ? resultLabel(exercise.lastResult) : ''}
              {!exercise.started && exercise.lastAt && <span className="text-soft">, {dateTime(exercise.lastAt)}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function details({ origin, document, page, difficulty, correction }: ExerciseLine): string {
  const from = { USER: 'Écrit par toi', AI: 'Inventé par l’IA', COMPUTED: 'Calculé par StudyHub', DOCUMENT: `${document}, page ${page}` }[origin]
  return [from, difficulty && difficultyLabel(difficulty).toLowerCase(), correction ? correctionLabel[correction] : 'sans correction'].filter(Boolean).join(', ')
}
