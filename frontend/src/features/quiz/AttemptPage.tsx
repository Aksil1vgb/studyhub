import { ArrowLeft } from 'lucide-react'
import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button } from '../../components/Button'
import { LoadError, Loading, Page } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { count } from '../../lib/format'
import type { QuizAttempt, QuizItem } from '../../lib/types'
import { useStudyTime } from '../activity/activity'
import { useCourse } from '../courses/courses'
import { forget, keepChoice, readChoice, useKeepWork } from '../resume/resume'
import { Choices } from './Choices'
import { Correction } from './Correction'
import { Statement } from './Statement'
import { levelLabel, levels, MAX_COUNT, useAnswer, useAttempt, useFinish, useStartQuiz } from './quiz'

export function AttemptPage() {
  const { attemptId = '' } = useParams()
  const attempt = useAttempt(attemptId)
  if (attempt.isPending) return <Loading />
  if (attempt.isError) return <LoadError error={attempt.error} retry={() => void attempt.refetch()} />
  return <Details key={attemptId} attempt={attempt.data} />
}

function Details({ attempt }: { attempt: QuizAttempt }) {
  const course = useCourse(attempt.courseId)
  useStudyTime(attempt.courseId)
  return (
    <Page
      title={attempt.finishedAt ? 'Résultat du QCM' : 'QCM'}
      above={
        <p className="mb-6">
          <Link
            to={`/cours/${attempt.courseId}/qcm`}
            className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-md border border-line px-3.5 py-1.5 font-medium hover:bg-hover"
          >
            <ArrowLeft size={18} aria-hidden className="shrink-0" />
            <span className="min-w-0 wrap-anywhere">{course.data ? `Retour : ${course.data.title}` : 'Retour au cours'}</span>
          </Link>
        </p>
      }
    >
      {attempt.finishedAt ? <Result attempt={attempt} /> : <Running attempt={attempt} course={course.data?.title} />}
    </Page>
  )
}

function Running({ attempt, course }: { attempt: QuizAttempt; course?: string }) {
  const { items, immediate } = attempt
  // La question est dans l'adresse : revenir du cours la retrouve. Sans elle, la série reprend à la première question sans réponse.
  const [params, setParams] = useSearchParams()
  const [first] = useState(() => Math.max(0, items.findIndex((i) => !i.chosen)))
  const asked = items.findIndex((i) => String(i.number) === params.get('question'))
  const index = asked < 0 ? first : asked
  const setIndex = (next: number) => void setParams({ question: String(items[next]?.number) }, { replace: true, preventScrollReset: true })
  const finish = useFinish(attempt.id)
  const item = items[index]
  useKeepWork('quiz', {
    path: `/qcm/${attempt.id}`,
    search: `?question=${item?.number}`,
    detail: `Question ${index + 1} sur ${items.length}${course ? `, ${course}` : ''}`,
  })
  if (!item) return null
  const last = index === items.length - 1
  const missing = items.filter((i) => !i.chosen).length
  return (
    <div className="max-w-2xl">
      <p className="mb-2 text-soft">
        Question {index + 1} sur {items.length}, {levelLabel(item.level).toLowerCase()}
      </p>
      <Question
        key={item.number}
        attemptId={attempt.id}
        item={item}
        submitLabel={immediate ? 'Valider' : last ? 'Enregistrer' : 'Enregistrer et continuer'}
        onAnswered={() => {
          setIndex(immediate || last ? index : index + 1)
        }}
      />
      <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {index > 0 && <Button onClick={() => setIndex(index - 1)}>Précédente</Button>}
        {!last && (
          <Button variant={item.correct === null ? 'secondary' : 'primary'} onClick={() => setIndex(index + 1)}>
            {item.chosen ? 'Suivante' : 'Passer'}
          </Button>
        )}
        {(last || missing === 0) && (
          <Button variant={missing === 0 ? 'primary' : 'secondary'} disabled={finish.isPending} onClick={() => finish.mutate(undefined)}>
            Terminer
          </Button>
        )}
      </div>
      {last && missing > 0 && (
        <p className="mt-3 text-soft">{count(missing, 'question sans réponse comptera comme fausse', 'questions sans réponse compteront comme fausses')}.</p>
      )}
      {finish.isError && (
        <p role="alert" className="mt-3 text-danger">
          {errorMessage(finish.error)}
        </p>
      )}
    </div>
  )
}

interface QuestionProps {
  attemptId: string
  item: QuizItem
  submitLabel: string
  onAnswered: () => void
}

function Question({ attemptId, item, submitLabel, onAnswered }: QuestionProps) {
  const [chosen, setChosen] = useState(() => readChoice(attemptId, item.number) ?? item.chosen ?? [])
  const answer = useAnswer(attemptId)
  const top = useRef<HTMLDivElement>(null)
  const corrected = item.correct !== null
  // Le lecteur d'écran et le clavier suivent la question, puis sa correction.
  useEffect(() => top.current?.focus({ preventScroll: true }), [corrected])

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (chosen.length && !answer.isPending) {
      answer.mutate(
        { number: item.number, chosen },
        {
          onSuccess: () => {
            keepChoice(attemptId, item.number, undefined)
            onAnswered()
          },
        },
      )
    }
  }

  return (
    <div ref={top} tabIndex={-1} className="outline-none">
      {corrected ? (
        <>
          <h2 className="mb-6 text-xl leading-snug font-semibold whitespace-pre-wrap wrap-anywhere">
            <Statement>{item.statement}</Statement>
          </h2>
          <Correction item={item} quizUrl={`/qcm/${attemptId}?question=${item.number}`} />
        </>
      ) : (
        <form onSubmit={submit}>
          <Choices
            item={item}
            chosen={chosen}
            onChange={(next) => {
              setChosen(next)
              keepChoice(attemptId, item.number, next)
            }}
          />
          <Button type="submit" variant="primary" className="mt-5" disabled={chosen.length === 0 || answer.isPending}>
            {submitLabel}
          </Button>
          {answer.isError && (
            <p role="alert" className="mt-3 text-danger">
              {errorMessage(answer.error)}
            </p>
          )}
        </form>
      )}
    </div>
  )
}

/** Uniquement des nombres constatés sur cette série. */
function Result({ attempt }: { attempt: QuizAttempt }) {
  const navigate = useNavigate()
  const start = useStartQuiz(attempt.courseId)
  const { items } = attempt
  useEffect(() => forget('quiz', `/qcm/${attempt.id}`), [attempt.id])
  // Retour du cours : la correction reprend à la question quittée.
  const { hash } = useLocation()
  const left = useRef<HTMLLIElement>(null)
  // Des accolades : dans Chrome, scrollIntoView rend une promesse, que React prendrait pour un nettoyage.
  useEffect(() => {
    left.current?.scrollIntoView()
  }, [])
  const right = items.filter((i) => i.correct).length
  // Une question supprimée ne peut plus être posée.
  const again = items.filter((i) => i.questionId)
  const restart = (mistakes: boolean) =>
    start.mutate(
      { levels: levels.map((l) => l.value), count: MAX_COUNT, immediate: attempt.immediate, mistakes, attemptId: attempt.id },
      { onSuccess: ({ id }) => void navigate(`/qcm/${id}`) },
    )
  return (
    <div className="max-w-3xl">
      <p className="text-3xl font-semibold">
        {count(right, 'bonne réponse', 'bonnes réponses')} sur {items.length}
      </p>
      <ul className="mt-3 text-soft">
        {levels.map(({ value, label }) => {
          const asked = items.filter((i) => i.level === value)
          return (
            asked.length > 0 && (
              <li key={value}>
                {label} : {asked.filter((i) => i.correct).length} sur {asked.length}
              </li>
            )
          )
        })}
      </ul>
      <div className="mt-6 flex flex-wrap gap-2">
        {again.some((i) => !i.correct) && (
          <Button variant="primary" disabled={start.isPending} onClick={() => restart(true)}>
            Refaire mes erreurs
          </Button>
        )}
        {again.length > 0 && (
          <Button disabled={start.isPending} onClick={() => restart(false)}>
            Recommencer la série
          </Button>
        )}
      </div>
      {start.isError && (
        <p role="alert" className="mt-3 text-danger">
          {errorMessage(start.error)}
        </p>
      )}
      <h2 className="mt-12 text-xl font-semibold">Correction</h2>
      <ol className="divide-y divide-line">
        {items.map((item) => (
          <li key={item.number} id={`question-${item.number}`} ref={hash === `#question-${item.number}` ? left : undefined} className="py-6">
            <p className="text-sm text-soft">
              Question {item.number}, {levelLabel(item.level).toLowerCase()}
            </p>
            <h3 className="mt-1 mb-4 text-lg font-semibold whitespace-pre-wrap wrap-anywhere">
              <Statement>{item.statement}</Statement>
            </h3>
            <Correction item={item} quizUrl={`/qcm/${attempt.id}#question-${item.number}`} />
          </li>
        ))}
      </ol>
    </div>
  )
}
