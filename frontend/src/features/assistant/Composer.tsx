import { ArrowUp, Square } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '../../components/Button'

interface Props {
  /** Raison pour laquelle on ne peut pas envoyer, affichée à la place du bouton. */
  blocked: string | null
  answering: boolean
  stopping: boolean
  onSend: (question: string) => Promise<unknown>
  onStop: () => void
  /** Choix du cours et du modèle. */
  children: ReactNode
}

export function Composer({ blocked, answering, stopping, onSend, onStop, children }: Props) {
  const [question, setQuestion] = useState('')
  const [sending, setSending] = useState(false)
  const canSend = !blocked && !answering && !sending && question.trim() !== ''

  async function send() {
    if (!canSend) return
    setSending(true)
    try {
      await onSend(question)
      setQuestion('')
    } catch {
      // Le message d'erreur est affiché par la page, et la question reste dans le champ.
    } finally {
      setSending(false)
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
      className="rounded-xl border border-field bg-page p-3 focus-within:border-primary"
    >
      <label htmlFor="question" className="sr-only">
        Ta question
      </label>
      <textarea
        id="question"
        rows={1}
        value={question}
        placeholder="Pose ta question"
        aria-describedby="aide-question"
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void send()
          }
        }}
        className="field-sizing-content max-h-60 min-h-9 w-full resize-none bg-transparent px-1 outline-none placeholder:text-soft"
      />
      <p id="aide-question" className="sr-only">
        Entrée pour envoyer, Maj et Entrée pour aller à la ligne.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {children}
        <div className="ml-auto">
          {answering ? (
            <Button disabled={stopping} onClick={onStop}>
              <Square size={16} aria-hidden /> Arrêter
            </Button>
          ) : (
            <Button type="submit" variant="primary" disabled={!canSend}>
              <ArrowUp size={18} aria-hidden /> Envoyer
            </Button>
          )}
        </div>
      </div>
      {blocked && <p className="mt-2 text-sm text-soft">{blocked}</p>}
    </form>
  )
}
