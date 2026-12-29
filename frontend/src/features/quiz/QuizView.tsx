import { Plus } from 'lucide-react'
import { useState, type SubmitEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import { SelectField } from '../../components/Field'
import { Menu } from '../../components/Menu'
import { LoadError, Loading } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { count, dateTime } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { QuizAttemptSummary, QuizLevel, QuizQuestion } from '../../lib/types'
import { SourceDetails } from '../study/SourceDetails'
import { WriteButton, WritingDialog, WritingProgress } from '../study/Writing'
import { QuestionDialog } from './QuestionDialog'
import { Statement } from './Statement'
import { levelLabel, levels, MAX_COUNT, useAbandon, useDeleteQuestion, useDiscardQuestion, useQuestions, useQuiz, useStartQuiz, withoutCode, type QuizOverview } from './quiz'

export function QuizView({ courseId }: { courseId: string }) {
  const quiz = useQuiz(courseId)
  if (quiz.isPending) return <Loading />
  if (quiz.isError) return <LoadError error={quiz.error} retry={() => void quiz.refetch()} />
  return <Content courseId={courseId} {...quiz.data} />
}

function Content({ courseId, questions, mistakes, attempts, writing }: { courseId: string } & QuizOverview) {
  const [dialog, setDialog] = useState<'write' | 'add' | null>(null)
  const [managing, setManaging] = useState(false)
  const total = Object.values(questions).reduce((sum, n) => sum + n, 0)
  const close = () => setDialog(null)
  return (
    <div className="max-w-3xl">
      <div className="mb-6 flex flex-wrap gap-2">
        <WriteButton label="Préparer des questions" primary={total === 0} disabled={writing?.running ?? false} onClick={() => setDialog('write')} />
        {!phone && (
          <Button onClick={() => setDialog('add')}>
            <Plus size={18} aria-hidden /> Nouvelle question
          </Button>
        )}
      </div>
      <WritingProgress courseId={courseId} material="quiz" job={writing} />
      {total === 0 && !writing?.running && (
        <p className="max-w-prose text-soft">
          Ce cours n’a pas encore de questions. {phone ? 'Prépare-les sur l’ordinateur, puis mets tes cours à jour.' : 'L’IA locale peut en préparer d’après tes documents validés, et tu peux écrire les tiennes.'}
        </p>
      )}
      <div className="space-y-12">
        {total > 0 && <Start courseId={courseId} questions={questions} mistakes={mistakes} />}
        {attempts.length > 0 && <History attempts={attempts} />}
        {!phone && (
          <section aria-label="Gestion des questions">
            <Button variant="quiet" className="-ml-3.5" aria-expanded={managing} onClick={() => setManaging(!managing)}>
              {managing ? 'Masquer les questions' : 'Gérer les questions'}
            </Button>
            {managing && <Questions courseId={courseId} />}
          </section>
        )}
      </div>
      {dialog === 'write' && <WritingDialog courseId={courseId} material="quiz" again={total > 0} onClose={close} />}
      {dialog === 'add' && <QuestionDialog courseId={courseId} question={null} onClose={close} />}
    </div>
  )
}

function Start({ courseId, questions, mistakes }: { courseId: string; questions: Record<QuizLevel, number>; mistakes: number }) {
  const navigate = useNavigate()
  const start = useStartQuiz(courseId)
  const [skipped, setSkipped] = useState<QuizLevel[]>([])
  const [size, setSize] = useState(10)
  const [immediate, setImmediate] = useState(true)
  const chosen = levels.map((l) => l.value).filter((level) => questions[level] > 0 && !skipped.includes(level))
  const available = Math.min(MAX_COUNT, chosen.reduce((sum, level) => sum + questions[level], 0))
  const open = { onSuccess: ({ id }: { id: string }) => void navigate(`/qcm/${id}`) }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (chosen.length && !start.isPending) start.mutate({ levels: chosen, count: size, immediate, mistakes: false }, open)
  }

  return (
    <section aria-labelledby="nouvelle-serie">
      <h2 id="nouvelle-serie" className="mb-4 text-xl font-semibold">
        Nouvelle série
      </h2>
      <form onSubmit={submit} className="space-y-6">
        <fieldset>
          <legend className="mb-1 font-medium">Niveaux</legend>
          <div className="grid gap-x-6 sm:grid-cols-2">
            {levels.map(({ value, label }) => (
              <label key={value} className={`flex min-h-10 items-center gap-3 ${questions[value] ? '' : 'text-soft'}`}>
                <input
                  type="checkbox"
                  disabled={!questions[value]}
                  checked={chosen.includes(value)}
                  onChange={(event) => setSkipped(event.target.checked ? skipped.filter((s) => s !== value) : [...skipped, value])}
                  className="size-5 shrink-0 accent-primary"
                />
                <span>
                  {label}, {questions[value] ? count(questions[value], 'question') : 'aucune question'}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-6 sm:grid-cols-2">
          <SelectField
            label="Nombre de questions"
            value={size}
            hint="Les questions jamais posées passent en premier."
            onChange={(event) => setSize(Number(event.target.value))}
          >
            {[5, 10, 20, MAX_COUNT].map((n) => (
              <option key={n} value={n}>
                {n === MAX_COUNT ? `Toutes (${MAX_COUNT} au plus)` : `${n} au plus`}
              </option>
            ))}
          </SelectField>
          <fieldset>
            <legend className="mb-1 font-medium">Correction</legend>
            {[
              { value: true, label: 'Après chaque réponse' },
              { value: false, label: 'À la fin de la série' },
            ].map(({ value, label }) => (
              <label key={label} className="flex min-h-10 items-center gap-3">
                <input type="radio" name="correction" checked={immediate === value} onChange={() => setImmediate(value)} className="size-5 accent-primary" />
                {label}
              </label>
            ))}
          </fieldset>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" disabled={chosen.length === 0 || start.isPending}>
            Commencer {chosen.length > 0 && `(${count(Math.min(size, available), 'question')})`}
          </Button>
          {mistakes > 0 && (
            <Button
              disabled={start.isPending}
              onClick={() => start.mutate({ levels: levels.map((l) => l.value), count: MAX_COUNT, immediate, mistakes: true }, open)}
            >
              Travailler mes erreurs ({mistakes})
            </Button>
          )}
        </div>
        {start.isError && (
          <p role="alert" className="text-danger">
            {errorMessage(start.error)}
          </p>
        )}
      </form>
    </section>
  )
}

function History({ attempts }: { attempts: QuizAttemptSummary[] }) {
  const abandon = useAbandon()
  return (
    <section aria-labelledby="historique">
      <h2 id="historique" className="mb-1 text-xl font-semibold">
        Historique
      </h2>
      <ul className="divide-y divide-line">
        {attempts.map(({ id, startedAt, finishedAt, total, answered, right }) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
            <Link to={`/qcm/${id}`} className="min-w-0 rounded-md underline-offset-4 hover:underline">
              <span className="block font-medium">
                {finishedAt ? `${count(right, 'bonne réponse', 'bonnes réponses')} sur ${total}` : `En cours, ${count(answered, 'réponse')} sur ${total}`}
              </span>
              <span className="block text-sm text-soft">{dateTime(startedAt)}</span>
            </Link>
            {!finishedAt && (
              <Button variant="quiet" disabled={abandon.isPending} onClick={() => abandon.mutate(id)}>
                Abandonner
              </Button>
            )}
          </li>
        ))}
      </ul>
      {abandon.isError && (
        <p role="alert" className="mt-3 text-danger">
          {errorMessage(abandon.error)}
        </p>
      )}
    </section>
  )
}

function Questions({ courseId }: { courseId: string }) {
  const questions = useQuestions(courseId)
  const discard = useDiscardQuestion()
  const remove = useDeleteQuestion()
  const [edited, setEdited] = useState<QuizQuestion | null>(null)
  if (questions.isPending) return <Loading />
  if (questions.isError) return <LoadError error={questions.error} retry={() => void questions.refetch()} />
  const failure = discard.error ?? remove.error
  return (
    <>
      <p className="mt-2 max-w-prose text-soft">
        {questions.data.length ? 'Ouvre une question pour voir sa réponse. Une question écartée n’est plus posée.' : 'Aucune question.'}
      </p>
      {failure && (
        <p role="alert" className="mt-3 text-danger">
          {errorMessage(failure)}
        </p>
      )}
      <ul className="divide-y divide-line">
        {questions.data.map((question) => (
          <li key={question.id} className="flex items-start gap-3 py-3">
            <details className="min-w-0 flex-1">
              <summary className="cursor-pointer rounded-md">
                <span className="font-medium wrap-anywhere whitespace-pre-wrap">
                  <Statement>{question.statement}</Statement>
                </span>
                <span className="block text-sm text-soft">
                  {levelLabel(question.level)}
                  {question.discarded && ', écartée'}
                </span>
              </summary>
              <ul className="mt-3 mb-2 space-y-2">
                {question.choices.map(({ text, correct, explanation }) => (
                  <li key={text} className="wrap-anywhere">
                    <span className="font-medium">{correct ? 'Juste' : 'Faux'} :</span> {text}
                    {explanation && <span className="block text-soft">{explanation}</span>}
                  </li>
                ))}
              </ul>
              <SourceDetails {...question} />
            </details>
            <Menu
              label={`Actions pour la question « ${withoutCode(question.statement)} »`}
              items={[
                { label: 'Modifier', onSelect: () => setEdited(question) },
                { label: question.discarded ? 'Reprendre' : 'Écarter', onSelect: () => discard.mutate({ id: question.id, discarded: !question.discarded }) },
                { label: 'Supprimer', danger: true, onSelect: () => remove.mutate(question.id) },
              ]}
            />
          </li>
        ))}
      </ul>
      {edited && <QuestionDialog courseId={courseId} question={edited} onClose={() => setEdited(null)} />}
    </>
  )
}
