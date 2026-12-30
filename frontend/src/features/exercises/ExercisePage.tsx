import { Lightbulb, Sparkles } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { TextArea } from '../../components/Field'
import { Menu } from '../../components/Menu'
import { LoadError, Loading, Page } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { Draft, draftStatus, useDraft } from '../../lib/draft'
import { dateTime, pageRange } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { BackgroundJob, Exercise, ExerciseAttempt } from '../../lib/types'
import { useStudyTime } from '../activity/activity'
import { reflow } from '../analysis/analysis'
import { useCourse } from '../courses/courses'
import { useKeepWork } from '../resume/resume'
import { SourceDetails } from '../study/SourceDetails'
import { ExerciseDialog } from './ExerciseDialog'
import { OpenSource, Solution, Text } from './Solution'
import { difficultyLabel, resultLabel, results, useDeleteExercise, useDiscardExercise, useExercise, useExerciseJob, useSaveAnswer, useStep } from './exercises'

export function ExercisePage() {
  const { exerciseId = '' } = useParams()
  const exercise = useExercise(exerciseId)
  if (exercise.isPending) return <Loading />
  if (exercise.isError) return <LoadError error={exercise.error} retry={() => void exercise.refetch()} />
  return <Details key={exerciseId} exercise={exercise.data} />
}

function Details({ exercise }: { exercise: Exercise }) {
  const { id, courseId, attempts } = exercise
  const course = useCourse(courseId)
  const navigate = useNavigate()
  useStudyTime(courseId)
  const discard = useDiscardExercise()
  const remove = useDeleteExercise()
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const listUrl = `/cours/${courseId}/exercices`
  const last = attempts[0]
  const detail = course.data ? `${exercise.title}, ${course.data.title}` : exercise.title
  useKeepWork('exercise', { path: `/exercices/${id}`, detail }, !!last?.result)
  const finished = attempts.filter((a) => a.finishedAt)
  const previous = last?.finishedAt ? finished.slice(1) : finished

  return (
    <Page
      title={exercise.title}
      above={
        <p className="mb-3 text-soft">
          <Link to={listUrl} className="underline-offset-4 hover:underline">
            {course.data ? `${course.data.title}, exercices` : 'Retour aux exercices'}
          </Link>
        </p>
      }
      actions={
        <Menu
          label="Actions pour l’exercice"
          items={[
            { label: 'Modifier', onSelect: () => setDialog('edit') },
            { label: exercise.discarded ? 'Reprendre' : 'Écarter', onSelect: () => discard.mutate({ id, discarded: !exercise.discarded }) },
            { label: 'Supprimer', danger: true, onSelect: () => setDialog('delete') },
          ]}
        />
      }
    >
      <div className="max-w-3xl space-y-10">
        {exercise.discarded && <p className="rounded-lg bg-panel p-4">Cet exercice est écarté : il n’apparaît plus dans la liste.</p>}
        {exercise.origin === 'AI' && exercise.correction === 'AI' && (
          <p className="rounded-lg bg-panel p-4">
            <strong className="font-semibold">Exercice inventé par l’IA, à vérifier.</strong> Dans nos essais, la plupart des exercices inventés contenaient une erreur, dans l’énoncé ou la correction. Ne retiens pas un résultat sans l’avoir retrouvé dans ton cours.
          </p>
        )}
        <Statement exercise={exercise} />
        {last?.revealedAt ? <Compared exercise={exercise} attempt={last} /> : <Working key={finished.length} exercise={exercise} attempt={last ?? null} />}
        {previous.length > 0 && <Previous attempts={previous} />}
        <Failure error={discard.error} />
      </div>
      {dialog === 'edit' && <ExerciseDialog courseId={courseId} exerciseId={id} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && (
        <FormDialog
          title="Supprimer cet exercice ?"
          submitLabel="Supprimer définitivement"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setDialog(null)}
          onSubmit={() => remove.mutate(id, { onSuccess: () => void navigate(listUrl) })}
        >
          <p>Tes réponses à cet exercice seront supprimées aussi. Cette action est irréversible.</p>
        </FormDialog>
      )}
    </Page>
  )
}

function Statement({ exercise }: { exercise: Exercise }) {
  const { statement, difficulty, notions, origin, edited, source } = exercise
  const facts = [difficulty && difficultyLabel(difficulty), notions.length > 0 && `Notions : ${notions.join(', ')}`].filter(Boolean)
  return (
    <section aria-label="Énoncé" className="space-y-4">
      {facts.length > 0 && <p className="text-soft">{facts.join('. ')}.</p>}
      <Text>{reflow(statement)}</Text>
      {origin === 'DOCUMENT' && source ? (
        <p className="text-sm text-soft">
          Énoncé de {source.title}, {pageRange(source)}
          {edited && ', modifié par toi'}. <OpenSource source={source} /> Les formules et les figures s’y lisent mieux.
        </p>
      ) : (
        <SourceDetails {...exercise} />
      )}
    </section>
  )
}

/** Essai en cours, sans la correction. */
function Working({ exercise, attempt }: { exercise: Exercise; attempt: ExerciseAttempt | null }) {
  const { id, hasHint, hint, correction, guiding, reviewing } = exercise
  const saveAnswer = useSaveAnswer(id)
  const [draft] = useState(
    () =>
      new Draft({ answer: attempt?.answer ?? '' }, ['answer'], async ({ answer }) => {
        await saveAnswer(answer)
        return { answer }
      }),
  )
  const { answer, status, error } = useDraft(draft)
  const [revealing, setRevealing] = useState(false)
  const step = useStep(id)
  const review = useExerciseJob(id, 'review')
  const empty = !answer.trim()

  return (
    <section aria-label="Essai en cours" className="space-y-5">
      <div className="space-y-2">
        <TextArea label="Ta réponse" rows={10} maxLength={20_000} value={answer} onChange={(event) => draft.edit({ answer: event.target.value })} />
        <p role="status" className={`text-sm ${status === 'failed' ? 'text-danger' : 'text-soft'}`}>
          {status === 'failed' ? `${errorMessage(error)} Ton texte est toujours ici.` : !empty && draftStatus[status]}
        </p>
        {status === 'failed' && <Button onClick={() => void draft.flush()}>Réessayer</Button>}
      </div>
      <div className="flex flex-wrap gap-2">
        {correction && (
          <Button variant={empty ? 'secondary' : 'primary'} onClick={() => setRevealing(true)}>
            Voir la correction
          </Button>
        )}
        {!phone && (
          <Button
            disabled={empty || review.start.isPending || reviewing?.running}
            onClick={async () => {
              if (await draft.flush()) review.start.mutate(undefined)
            }}
          >
            <Sparkles size={18} aria-hidden /> Faire relire ma réponse
          </Button>
        )}
        {hasHint && !hint && (
          <Button disabled={step.isPending} onClick={() => step.mutate('hint')}>
            <Lightbulb size={18} aria-hidden /> Voir un indice
          </Button>
        )}
      </div>
      <Failure error={step.error} />
      {hint && (
        <div className="space-y-2">
          <h2 className="font-semibold">Indice</h2>
          <Text>{hint}</Text>
        </div>
      )}
      <Job job={reviewing} doing="Le modèle relit ta réponse." note={correction ? undefined : 'Il résout d’abord l’exercice deux fois, ce qui prend quelques minutes.'} failed="Le modèle n’a pas donné d’avis utilisable. Tu peux réessayer." {...review} />
      {attempt?.review && !reviewing?.running && <Review review={attempt.review} />}
      <Guide exercise={exercise} />
      <Job job={guiding} doing="Le modèle prépare les aides." note={correction ? undefined : 'Il résout d’abord l’exercice deux fois pour vérifier sa correction. Compte quelques minutes.'} failed="Le modèle n’a pas donné d’aide utilisable. Tu peux réessayer." {...useExerciseJob(id, 'guide')} />
      {revealing && (
        <FormDialog
          title="Voir la correction ?"
          submitLabel="Voir la correction"
          pending={step.isPending}
          error={step.error}
          onClose={() => setRevealing(false)}
          onSubmit={async () => {
            if (await draft.flush()) step.mutate('correction')
          }}
        >
          <p>
            {empty && 'Tu n’as encore rien écrit. Même une ébauche aide à retenir la méthode. '}
            Ta réponse ne pourra plus changer pour cet essai.
          </p>
        </FormDialog>
      )}
    </section>
  )
}

/** Propose de faire rédiger ce qui manque. */
function Guide({ exercise: { id, hasHint, correction, guiding } }: { exercise: Exercise }) {
  const { start } = useExerciseJob(id, 'guide')
  if (phone) return correction ? null : <p className="text-soft">Cet exercice n’a pas de correction. Tu peux en préparer une sur l’ordinateur.</p>
  if (guiding?.running || (correction && (correction !== 'TEACHER' || hasHint))) return null
  return (
    <div className="space-y-3 border-t border-line pt-5">
      <p className="max-w-prose text-soft">
        {correction === 'TEACHER'
          ? 'L’IA locale peut préparer un indice, la méthode et des explications d’après la correction de l’enseignant.'
          : 'Cet exercice n’a pas de correction. L’IA locale peut en rédiger une, avec un indice et la méthode. Elle la garde seulement si elle trouve deux fois la même réponse, et la correction reste cachée jusqu’à ta demande.'}
      </p>
      <Button disabled={start.isPending} onClick={() => start.mutate(undefined)}>
        <Sparkles size={18} aria-hidden /> Préparer les aides
      </Button>
      <Failure error={start.error} />
    </div>
  )
}

interface JobProps extends ReturnType<typeof useExerciseJob> {
  job: BackgroundJob | null
  doing: string
  note?: string
  failed: string
}

function Job({ job, doing, note, failed, start, stop }: JobProps) {
  if (job?.running) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel p-4">
        <p role="status">
          {doing} {note}
        </p>
        <Button disabled={stop.isPending} onClick={() => stop.mutate(undefined)}>
          Arrêter
        </Button>
        <Failure error={stop.error} />
      </div>
    )
  }
  return <Failure error={start.error ?? (job?.error ? new Error(job.error) : job?.skipped ? new Error(failed) : null)} />
}

function Review({ review: { right, wrong, advice } }: { review: NonNullable<ExerciseAttempt['review']> }) {
  return (
    <section aria-label="Avis de l’IA sur ta réponse" className="space-y-3 rounded-lg bg-panel p-4">
      <h2 className="font-semibold">Avis de l’IA sur ta réponse</h2>
      {right.length > 0 && <Remarks title="Ce qui est juste" texts={right} />}
      {wrong.length > 0 && <Remarks title="À reprendre" texts={wrong} />}
      {advice && <p className="whitespace-pre-wrap wrap-anywhere">{advice}</p>}
      <p className="text-sm text-soft">Cet avis peut se tromper. Il porte sur ta réponse au moment où tu l’as demandé.</p>
    </section>
  )
}

function Remarks({ title, texts }: { title: string; texts: string[] }) {
  return (
    <div>
      <h3 className="font-medium">{title}</h3>
      <ul className="list-disc space-y-1 pl-5">
        {texts.map((text) => (
          <li key={text} className="wrap-anywhere">
            {text}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Réponse à côté de la correction, puis jugement de la personne. */
function Compared({ exercise, attempt }: { exercise: Exercise; attempt: ExerciseAttempt }) {
  const step = useStep(exercise.id)
  return (
    <>
      <section aria-labelledby="reponse" className="space-y-4">
        <h2 id="reponse" className="text-xl font-semibold">
          Ta réponse
        </h2>
        {attempt.answer.trim() ? <Text>{attempt.answer}</Text> : <p className="text-soft">Tu n’as rien écrit pour cet essai.</p>}
        {attempt.review && <Review review={attempt.review} />}
      </section>
      {exercise.solution && (
        <section aria-labelledby="correction" className="space-y-6">
          <h2 id="correction" className="text-xl font-semibold">
            Correction
          </h2>
          <Solution solution={exercise.solution} />
        </section>
      )}
      <section aria-label="Résultat" className="space-y-4 border-t border-line pt-6">
        {attempt.result ? (
          <>
            <p className="text-lg font-semibold">{resultLabel(attempt.result)}</p>
            <Button variant="primary" disabled={step.isPending} onClick={() => step.mutate('attempts')}>
              Refaire l’exercice
            </Button>
          </>
        ) : (
          <>
            <p>Compare ta réponse avec la correction, étape par étape. Comment l’as-tu réussi ?</p>
            <div className="flex flex-wrap gap-2">
              {results.map(({ value, label }) => (
                <Button key={value} disabled={step.isPending} onClick={() => step.mutate({ result: value })}>
                  {label}
                </Button>
              ))}
            </div>
          </>
        )}
        <Failure error={step.error} />
      </section>
    </>
  )
}

function Previous({ attempts }: { attempts: ExerciseAttempt[] }) {
  return (
    <section aria-labelledby="essais">
      <h2 id="essais" className="mb-1 text-xl font-semibold">
        Essais précédents
      </h2>
      <ul className="divide-y divide-line">
        {attempts.map(({ id, answer, result, finishedAt, hintSeen }) => (
          <li key={id} className="py-3">
            <details>
              <summary className="cursor-pointer rounded-md">
                {result && resultLabel(result)}
                {hintSeen && ', avec l’indice'}
                <span className="text-soft">, {finishedAt && dateTime(finishedAt)}</span>
              </summary>
              <div className="mt-3">{answer.trim() ? <Text>{answer}</Text> : <p className="text-soft">Aucune réponse écrite.</p>}</div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Failure({ error }: { error: unknown }): ReactNode {
  return error ? (
    <p role="alert" className="text-danger">
      {errorMessage(error)}
    </p>
  ) : null
}
