import { Check, X } from 'lucide-react'
import { Button } from '../../components/Button'
import { errorMessage } from '../../lib/api'
import { phone } from '../../lib/phone'
import type { QuizItem } from '../../lib/types'
import { SourceDetails } from '../study/SourceDetails'
import { useDiscardQuestion } from './quiz'

/** Verdict, choix expliqués un par un et passage du cours. */
export function Correction({ item, quizUrl }: { item: QuizItem; quizUrl?: string }) {
  const discard = useDiscardQuestion()
  const { questionId } = item
  return (
    <div className="space-y-4">
      <p className={`flex items-center gap-2 font-semibold ${item.correct ? 'text-success' : 'text-danger'}`}>
        {item.correct ? <Check size={20} aria-hidden /> : <X size={20} aria-hidden />}
        {item.correct ? 'Bonne réponse' : item.chosen ? 'Mauvaise réponse' : 'Sans réponse'}
      </p>
      <ul className="space-y-3">
        {item.choices.map((choice, index) => {
          const chosen = item.chosen?.includes(index) ?? false
          return (
            <li key={index} className="flex gap-3">
              {choice.correct ? (
                <Check size={20} aria-hidden className="mt-0.5 shrink-0 text-success" />
              ) : (
                <X size={20} aria-hidden className={`mt-0.5 shrink-0 ${chosen ? 'text-danger' : 'text-soft'}`} />
              )}
              <div className="min-w-0">
                <p className={`whitespace-pre-wrap wrap-anywhere ${choice.correct ? 'font-medium' : ''}`}>{choice.text}</p>
                <p className="text-soft whitespace-pre-wrap wrap-anywhere">
                  <span className="font-medium">
                    {choice.correct ? 'Juste' : 'Faux'}
                    {chosen && ', ton choix'}.
                  </span>{' '}
                  {choice.explanation}
                </p>
              </div>
            </li>
          )
        })}
      </ul>
      <SourceDetails {...item} quizUrl={quizUrl} />
      {item.origin === 'AI' && questionId && (
        <p className="text-sm text-soft">
          {discard.isSuccess ? (
            <span role="status">Cette question ne sera plus posée. Tu peux la reprendre dans « Gérer les questions ».</span>
          ) : (
            <>
              Les explications sont de l’IA et peuvent se tromper : le passage du cours fait foi.
              {!phone && (
                <Button variant="quiet" className="px-2! text-sm" disabled={discard.isPending} onClick={() => discard.mutate({ id: questionId, discarded: true })}>
                  Écarter cette question
                </Button>
              )}
            </>
          )}
        </p>
      )}
      {discard.isError && (
        <p role="alert" className="text-danger">
          {errorMessage(discard.error)}
        </p>
      )}
    </div>
  )
}
