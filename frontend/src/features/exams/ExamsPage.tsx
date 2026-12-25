import { useState, type SubmitEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { SelectField, TextField } from '../../components/Field'
import { Empty, LoadError, Loading, Page } from '../../components/Page'
import { ApiError, errorMessage } from '../../lib/api'
import { count, dateTime } from '../../lib/format'
import type { ExamPool, ExamSummary, ExerciseDifficulty, QuizLevel, Subject } from '../../lib/types'
import { difficulties } from '../exercises/exercises'
import { levels } from '../quiz/quiz'
import { useSubjects } from '../subjects/subjects'
import { examState, suggestedMinutes, useDeleteExam, useExams, usePool, useStartExam } from './exams'

const MAX_QUESTIONS = 60
const MAX_EXERCISES = 10

export function ExamsPage() {
  const exams = useExams()
  const pool = usePool()
  const subjects = useSubjects()
  // Ici et non dans le formulaire, qui disparaît dès que l'examen existe, avant l'ouverture de sa page.
  const start = useStartExam()
  if (exams.isPending || pool.isPending || subjects.isPending) return <Loading />
  if (exams.isError) return <LoadError error={exams.error} retry={() => void exams.refetch()} />
  if (pool.isError) return <LoadError error={pool.error} retry={() => void pool.refetch()} />
  if (subjects.isError) return <LoadError error={subjects.error} retry={() => void subjects.refetch()} />
  const running = exams.data.find((e) => !e.finishedAt)
  return (
    <Page title="Examens blancs">
      <div className="max-w-3xl space-y-12">
        {running ? (
          <p className="rounded-lg bg-panel p-4">
            <strong className="font-semibold">{running.title}</strong> est en cours, et le temps continue.{' '}
            <Link to={`/examens/${running.id}`} className="text-primary underline underline-offset-4">
              Reprendre l’examen
            </Link>
          </p>
        ) : pool.data.length === 0 ? (
          <Empty
            title="Il manque des questions"
            action={
              <Link to="/cours" className="text-primary underline underline-offset-4">
                Choisir un cours
              </Link>
            }
          >
            Un examen reprend les questions de QCM et les exercices corrigés de tes cours. Prépares-en d’abord dans un cours, onglets QCM et Exercices.
          </Empty>
        ) : (
          <NewExam pool={pool.data} subjects={subjects.data} start={start} />
        )}
        {exams.data.length > 0 && <History exams={exams.data} />}
      </div>
    </Page>
  )
}

const sum = (counts: Partial<Record<string, number>>, keys: string[]) => keys.reduce((total, key) => total + (counts[key] ?? 0), 0)

function NewExam({ pool, subjects, start }: { pool: ExamPool[]; subjects: Subject[]; start: ReturnType<typeof useStartExam> }) {
  const navigate = useNavigate()
  const [title, setTitle] = useState(() => `Examen blanc du ${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`)
  const [courseIds, setCourseIds] = useState<string[]>([])
  const [skipped, setSkipped] = useState<QuizLevel[]>([])
  const [difficulty, setDifficulty] = useState<ExerciseDifficulty | ''>('')
  const [shuffled, setShuffled] = useState(true)
  // Vide : la valeur proposée, qui suit les cours choisis.
  const [questionText, setQuestionText] = useState('')
  const [exerciseText, setExerciseText] = useState('')
  const [minuteText, setMinuteText] = useState('')

  const chosenLevels = levels.map((l) => l.value).filter((level) => !skipped.includes(level))
  const chosen = pool.filter((p) => courseIds.includes(p.courseId))
  const available = chosen.reduce((total, p) => total + sum(p.questions, chosenLevels), 0)
  const availableExercises = chosen.reduce(
    (total, p) => total + (difficulty ? (p.exercises[difficulty] ?? 0) : p.unrated + sum(p.exercises, difficulties.map((d) => d.value))),
    0,
  )
  const maxQuestions = Math.min(MAX_QUESTIONS, available)
  const maxExercises = Math.min(MAX_EXERCISES, availableExercises)
  const questions = questionText === '' ? Math.min(20, maxQuestions) : Number(questionText)
  const exercises = exerciseText === '' ? Math.min(1, maxExercises) : Number(exerciseText)
  const minutes = minuteText === '' ? suggestedMinutes(questions, exercises) : Number(minuteText)
  const fields = start.error instanceof ApiError ? start.error.fields : {}

  function toggle(ids: string[], on: boolean) {
    setCourseIds(on ? [...new Set([...courseIds, ...ids])] : courseIds.filter((id) => !ids.includes(id)))
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (start.isPending) return
    start.mutate(
      { title, courseIds, questions, levels: chosenLevels, exercises, difficulty: difficulty || null, minutes, shuffled },
      { onSuccess: ({ summary }) => void navigate(`/examens/${summary.id}`) },
    )
  }

  return (
    <section aria-labelledby="nouvel-examen">
      <h2 id="nouvel-examen" className="mb-4 text-xl font-semibold">
        Nouvel examen
      </h2>
      <form onSubmit={submit} className="space-y-8">
        <TextField label="Titre" value={title} maxLength={200} required error={fields.title} onChange={(event) => setTitle(event.target.value)} />
        <fieldset>
          <legend className="font-medium">Cours</legend>
          <p className="mb-2 text-sm text-soft">Seuls les cours qui ont des questions ou des exercices corrigés apparaissent. Un exercice inventé par l’IA compte seulement si tu as modifié sa correction.</p>
          <div className="max-h-96 space-y-4 overflow-y-auto rounded-md border border-line p-4">
            {subjects.map((subject) => {
              const courses = pool.filter((p) => p.subjectId === subject.id)
              const ids = courses.map((c) => c.courseId)
              const checked = ids.filter((id) => courseIds.includes(id)).length
              return (
                courses.length > 0 && (
                  <div key={subject.id}>
                    <label className="flex min-h-10 items-center gap-3 font-semibold">
                      <input
                        type="checkbox"
                        checked={checked === ids.length}
                        ref={(input) => {
                          if (input) input.indeterminate = checked > 0 && checked < ids.length
                        }}
                        onChange={(event) => toggle(ids, event.target.checked)}
                        className="size-5 shrink-0 accent-primary"
                      />
                      {subject.name}
                    </label>
                    {courses.map((course) => (
                      <label key={course.courseId} className="flex min-h-10 items-center gap-3 pl-8">
                        <input
                          type="checkbox"
                          checked={courseIds.includes(course.courseId)}
                          onChange={(event) => toggle([course.courseId], event.target.checked)}
                          className="size-5 shrink-0 accent-primary"
                        />
                        <span className="min-w-0 wrap-anywhere">
                          {course.title}
                          <span className="block text-sm text-soft">{contents(course)}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )
              )
            })}
          </div>
        </fieldset>
        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            label="Questions de QCM"
            type="number"
            min={0}
            max={maxQuestions}
            value={questionText === '' ? questions : questionText}
            hint={`${count(available, 'question disponible', 'questions disponibles')}. 1 point chacune.`}
            error={fields.questions}
            onChange={(event) => setQuestionText(event.target.value || '0')}
          />
          <TextField
            label="Exercices à rédiger"
            type="number"
            min={0}
            max={maxExercises}
            value={exerciseText === '' ? exercises : exerciseText}
            hint={`${count(availableExercises, 'exercice corrigé disponible', 'exercices corrigés disponibles')}. 5 points chacun.`}
            error={fields.exercises}
            onChange={(event) => setExerciseText(event.target.value || '0')}
          />
          <fieldset>
            <legend className="mb-1 font-medium">Niveaux des questions</legend>
            {levels.map(({ value, label }) => (
              <label key={value} className="flex min-h-10 items-center gap-3">
                <input
                  type="checkbox"
                  checked={!skipped.includes(value)}
                  onChange={(event) => setSkipped(event.target.checked ? skipped.filter((s) => s !== value) : [...skipped, value])}
                  className="size-5 shrink-0 accent-primary"
                />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="space-y-6">
            <SelectField label="Difficulté des exercices" value={difficulty} onChange={(event) => setDifficulty(event.target.value as ExerciseDifficulty | '')}>
              <option value="">Toutes</option>
              {difficulties.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Durée en minutes"
              type="number"
              min={1}
              max={600}
              value={minuteText === '' ? minutes : minuteText}
              hint="Proposée : 1 min 30 par question et 15 min par exercice."
              error={fields.minutes}
              onChange={(event) => setMinuteText(event.target.value || '1')}
            />
          </div>
        </div>
        <label className="flex min-h-10 items-center gap-3">
          <input type="checkbox" checked={shuffled} onChange={(event) => setShuffled(event.target.checked)} className="size-5 shrink-0 accent-primary" />
          Mélanger les questions des différents cours
        </label>
        <div className="space-y-3">
          <Button type="submit" variant="primary" disabled={courseIds.length === 0 || questions + exercises === 0 || start.isPending}>
            Commencer l’examen
          </Button>
          <p className="max-w-prose text-sm text-soft">
            Le chronomètre part tout de suite et ne s’arrête pas, même si tu fermes la page. Pas d’indice ni de correction avant la fin.
          </p>
          {start.isError && (
            <p role="alert" className="text-danger">
              {errorMessage(start.error)}
            </p>
          )}
        </div>
      </form>
    </section>
  )
}

function contents({ questions, exercises, unrated }: ExamPool): string {
  const total = sum(questions, levels.map((l) => l.value))
  const exerciseTotal = unrated + sum(exercises, difficulties.map((d) => d.value))
  return [total > 0 && count(total, 'question'), exerciseTotal > 0 && count(exerciseTotal, 'exercice')].filter(Boolean).join(', ')
}

function History({ exams }: { exams: ExamSummary[] }) {
  const remove = useDeleteExam()
  const [deleting, setDeleting] = useState<ExamSummary | null>(null)
  return (
    <section aria-labelledby="historique">
      <h2 id="historique" className="mb-1 text-xl font-semibold">
        Historique
      </h2>
      <ul className="divide-y divide-line">
        {exams.map((exam) => (
          <li key={exam.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
            <Link to={`/examens/${exam.id}`} className="min-w-0 rounded-md underline-offset-4 hover:underline">
              <span className="block font-medium wrap-anywhere">{exam.title}</span>
              <span className="block text-sm text-soft">
                {examState(exam)}, {dateTime(exam.startedAt)}
              </span>
            </Link>
            <Button variant="quiet" aria-label={`${exam.finishedAt ? 'Supprimer' : 'Abandonner'} « ${exam.title} »`} onClick={() => setDeleting(exam)}>
              {exam.finishedAt ? 'Supprimer' : 'Abandonner'}
            </Button>
          </li>
        ))}
      </ul>
      {deleting && (
        <FormDialog
          title={deleting.finishedAt ? 'Supprimer cet examen ?' : 'Abandonner cet examen ?'}
          submitLabel={deleting.finishedAt ? 'Supprimer définitivement' : 'Abandonner'}
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setDeleting(null)}
          onSubmit={() => remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
        >
          <p>Tes réponses seront supprimées et ne compteront plus dans ta progression. Cette action est irréversible.</p>
        </FormDialog>
      )}
    </section>
  )
}
