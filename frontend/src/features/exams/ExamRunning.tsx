import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { TextArea } from '../../components/Field'
import { errorMessage } from '../../lib/api'
import { Draft, draftStatus, useDraft } from '../../lib/draft'
import { count } from '../../lib/format'
import type { Exam, ExamItem } from '../../lib/types'
import { useStudyTime } from '../activity/activity'
import { reflow } from '../analysis/analysis'
import { difficultyLabel } from '../exercises/exercises'
import { Text } from '../exercises/Solution'
import { Choices } from '../quiz/Choices'
import { clock, useFinishExam, useSaveExamAnswer } from './exams'

type Answer = { chosen: number[]; answer: string }
type AnswerDraft = Draft<Answer, keyof Answer>

const answered = ({ question, answer }: ExamItem) => (question ? question.chosen !== null : answer.trim() !== '')

/** Aucune correction n'est ici : le serveur ne les envoie qu'après la fin. */
export function ExamRunning({ exam: { summary, items }, deadline }: { exam: Exam; deadline: number }) {
  const save = useSaveExamAnswer(summary.id)
  // Un brouillon par question, gardé jusqu'à la fin : revenir en arrière retrouve ce qui n'est pas encore enregistré.
  const [drafts] = useState(() =>
    items.map(
      (item): AnswerDraft =>
        new Draft({ chosen: item.question?.chosen ?? [], answer: item.answer }, ['chosen', 'answer'], async (answer) => {
          await save(item, answer)
          return answer
        }),
    ),
  )
  const [index, setIndex] = useState(() => Math.max(0, items.findIndex((i) => !answered(i))))
  const [finishing, setFinishing] = useState(false)
  const finish = useFinishExam(summary.id)
  const top = useRef<HTMLDivElement>(null)

  async function end() {
    await Promise.all(drafts.map((draft) => draft.flush()))
    finish.mutate(undefined)
  }
  function go(to: number) {
    setIndex(to)
    top.current?.focus({ preventScroll: true })
    top.current?.scrollIntoView?.({ block: 'nearest' })
  }

  const item = items[index]
  const draft = drafts[index]
  if (!item || !draft) return null
  const last = index === items.length - 1
  const missing = items.filter((i) => !answered(i)).length
  return (
    <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[1fr_16rem]">
      {item.courseId && <StudyTime key={item.courseId} courseId={item.courseId} />}
      <div className="space-y-5 lg:order-last">
        <Timer deadline={deadline} onEnd={() => void end()} />
        <nav aria-label="Questions de l’examen">
          <ol className="flex flex-wrap gap-1.5">
            {items.map((i, to) => (
              <li key={i.number}>
                <button
                  type="button"
                  aria-current={to === index ? 'step' : undefined}
                  aria-label={`${i.question ? 'Question' : 'Exercice'} ${i.number}, ${answered(i) ? 'réponse enregistrée' : 'sans réponse'}`}
                  onClick={() => go(to)}
                  className={`size-10 rounded-md border tabular-nums ${answered(i) ? 'border-primary bg-primary text-on-primary' : 'border-field hover:bg-hover'} ${to === index ? 'outline-2 outline-offset-2 outline-primary' : ''}`}
                >
                  {i.number}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <p className="text-sm text-soft">
          {count(items.length - missing, 'réponse enregistrée', 'réponses enregistrées')} sur {items.length}
        </p>
        <Button onClick={() => setFinishing(true)}>Terminer l’examen</Button>
        {finish.isError && (
          <p role="alert" className="text-danger">
            {errorMessage(finish.error)}
          </p>
        )}
      </div>
      <div ref={top} tabIndex={-1} className="max-w-2xl min-w-0 outline-none">
        <p className="mb-2 text-soft">
          {item.question ? 'Question' : 'Exercice'} {index + 1} sur {items.length}, {item.course}
        </p>
        <Answering key={item.number} item={item} draft={draft} />
        <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          {index > 0 && <Button onClick={() => go(index - 1)}>Précédente</Button>}
          {last ? (
            <Button variant="primary" onClick={() => setFinishing(true)}>
              Terminer
            </Button>
          ) : (
            <Button variant="primary" onClick={() => go(index + 1)}>
              Suivante
            </Button>
          )}
        </div>
      </div>
      {finishing && (
        <FormDialog
          title="Terminer l’examen ?"
          submitLabel="Terminer et voir la correction"
          pending={finish.isPending}
          error={finish.error}
          onClose={() => setFinishing(false)}
          onSubmit={() => void end()}
        >
          <p>
            {missing > 0 && `${count(missing, 'question n’a pas de réponse', 'questions n’ont pas de réponse')}. `}
            Tes réponses ne pourront plus changer.
          </p>
        </FormDialog>
      )}
    </div>
  )
}

function StudyTime({ courseId }: { courseId: string }) {
  useStudyTime(courseId)
  return null
}

function Answering({ item, draft }: { item: ExamItem; draft: AnswerDraft }) {
  const { chosen, answer, status, error } = useDraft(draft)
  return (
    <div className="space-y-4">
      {item.question && (
        <Choices
          item={item.question}
          chosen={chosen}
          onChange={(next) => {
            draft.edit({ chosen: next })
            void draft.flush()
          }}
        />
      )}
      {item.exercise && (
        <>
          <h2 className="text-xl font-semibold wrap-anywhere">{item.exercise.title}</h2>
          {item.exercise.difficulty && <p className="text-soft">{difficultyLabel(item.exercise.difficulty)}</p>}
          <Text>{reflow(item.exercise.statement)}</Text>
          <TextArea
            label="Ta réponse"
            hint="Tu peux aussi rédiger sur papier : tu compareras avec la correction à la fin."
            rows={12}
            maxLength={20_000}
            value={answer}
            onChange={(event) => draft.edit({ answer: event.target.value })}
          />
        </>
      )}
      <div className="flex min-h-6 flex-wrap items-center gap-3 text-sm">
        <p role="status" className={status === 'failed' ? 'text-danger' : 'text-soft'}>
          {status === 'failed' ? `${errorMessage(error)} Ta réponse est toujours ici.` : (chosen.length > 0 || answer !== '') && draftStatus[status]}
        </p>
        {status === 'failed' && <Button onClick={() => void draft.flush()}>Réessayer</Button>}
      </div>
    </div>
  )
}

/** Le serveur donne le temps restant, et refuse lui-même une réponse trop tardive. */
function Timer({ deadline, onEnd }: { deadline: number; onEnd: () => void }) {
  const left = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(left)
  const ended = useRef(false)
  const tick = useEffectEvent(() => {
    const now = left()
    setSeconds(now)
    if (now === 0 && !ended.current) {
      ended.current = true
      onEnd()
    }
  })
  useEffect(() => {
    const timer = setInterval(() => tick(), 500)
    return () => clearInterval(timer)
  }, [])
  const warning = seconds === 0 ? 'Le temps est écoulé.' : seconds <= 60 ? 'Il reste moins d’une minute.' : seconds <= 300 ? 'Il reste moins de 5 minutes.' : ''
  return (
    <div>
      <p role="timer" aria-label={`Temps restant : ${clock(seconds)}`} className={`text-4xl font-semibold tabular-nums ${seconds <= 300 ? 'text-danger' : ''}`}>
        {clock(seconds)}
      </p>
      <p role="status" className="text-sm text-danger">
        {warning}
      </p>
    </div>
  )
}
