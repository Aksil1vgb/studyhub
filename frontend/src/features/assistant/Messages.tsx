import { FileSearch, FileText, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { Markdown } from '../../components/Markdown'
import { decimal } from '../../lib/format'
import type { Message } from '../../lib/types'
import { Sources } from './Sources'

interface Props {
  messages: Message[]
  /** Réponse en cours de rédaction. */
  live: { text: string; thinking: boolean; searching: boolean; online: string | null } | null
  canRetry: boolean
  /** `documents` impose de répondre avec ou sans eux ; sinon, le choix en cours s'applique. */
  onRetry: (documents?: boolean) => void
}

const ends = { COMPLETE: null, INTERRUPTED: 'Réponse interrompue.', TRUNCATED: 'Réponse coupée : longueur maximale atteinte.' }

export function Messages({ messages, live, canRetry, onRetry }: Props) {
  // Pendant une nouvelle rédaction, l'ancienne réponse à la dernière question laisse sa place.
  const shown = live && messages.at(-1)?.role === 'ASSISTANT' ? messages.slice(0, -1) : messages
  const unanswered = !live && shown.at(-1)?.role === 'USER'
  return (
    <>
      <ol className="space-y-8">
        {shown.map((message, index) =>
          message.role === 'USER' ? (
            <li key={message.id} data-question>
              <h2 className="sr-only">Toi</h2>
              <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-panel px-4 py-3 whitespace-pre-wrap wrap-anywhere">{message.content}</p>
            </li>
          ) : (
            <li key={message.id}>
              <Answer message={message} last={index === shown.length - 1 && canRetry} onRetry={onRetry} />
            </li>
          ),
        )}
        {live && (
          <li>
            <h2 className="sr-only">Assistant</h2>
            {live.text ? (
              <Markdown citation={(passage) => <sup>{passage}</sup>}>{live.text}</Markdown>
            ) : live.searching ? (
              <p className="text-soft">Recherche dans tes documents…</p>
            ) : (
              <Waiting key={`${live.thinking}${live.online}`} thinking={live.thinking} online={live.online} />
            )}
          </li>
        )}
      </ol>
      {unanswered && (
        <div className="mt-6">
          <Button disabled={!canRetry} onClick={() => onRetry()}>
            Demander la réponse
          </Button>
        </div>
      )}
    </>
  )
}

/** Ce que le mode automatique a décidé, quand cela mérite une explication. */
const routes: Partial<Record<NonNullable<Message['route']>, string>> = {
  DEMANDING: 'Question difficile, envoyée en ligne.',
  NO_COURSE: 'Question difficile restée sur ton ordinateur, car aucun cours n’est choisi.',
  NOT_ALLOWED: 'Question difficile restée sur ton ordinateur : un de ses cours n’est pas autorisé en ligne.',
  LIMIT: 'Question difficile restée sur ton ordinateur : le plafond de dépense du mois est atteint.',
  CLOUD_FAILED: 'Le modèle en ligne n’a pas répondu : la réponse vient de ton ordinateur.',
}

const origins = {
  DOCUMENTS: { icon: FileText, label: 'D’après tes documents' },
  GENERAL: { icon: Sparkles, label: 'Connaissances du modèle, à vérifier avec ton cours' },
  NOT_FOUND: { icon: FileSearch, label: 'Absent de tes documents' },
}

function Answer({ message, last, onRetry }: { message: Message; last: boolean; onRetry: Props['onRetry'] }) {
  const sources = useRef<HTMLDivElement>(null)
  const { icon: Icon, label } = origins[message.origin]
  const cited = message.sources.some((s) => s.cited)
  // Le navigateur fait défiler la page jusqu'à l'élément.
  const show = (passage: number) => sources.current?.querySelector<HTMLElement>(`[data-passage="${passage}"]`)?.focus()
  return (
    <>
      <h2 className="sr-only">Assistant</h2>
      <p className="mb-2 flex items-center gap-2 text-sm font-medium text-soft">
        <Icon size={16} aria-hidden className="shrink-0" /> {label}
      </p>
      <Markdown
        citation={(passage) => (
          <button
            type="button"
            aria-label={`Voir le passage ${passage}`}
            onClick={() => show(passage)}
            className="mx-0.5 inline-block min-w-6 rounded bg-panel px-1.5 text-sm font-semibold text-primary hover:bg-hover"
          >
            {passage}
          </button>
        )}
      >
        {message.content}
      </Markdown>
      {message.origin === 'DOCUMENTS' && !cited && (
        <p className="mt-3 max-w-prose font-medium">Le modèle n’a cité aucun passage : vérifie cette réponse dans ton cours avant de t’y fier.</p>
      )}
      {message.origin === 'NOT_FOUND' && (
        <div className="mt-3 max-w-prose space-y-3">
          <p>Essaie avec les mots de ton cours, ou choisis un autre cours. Le modèle peut aussi répondre avec ses propres connaissances.</p>
          {last && <Button onClick={() => onRetry(false)}>Répondre sans mes documents</Button>}
        </div>
      )}
      <Sources sources={message.sources} answer={message.content} listRef={sources} />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 text-sm text-soft">
        {message.model && (
          <p>
            {ends[message.status]} {message.model}, {message.cloud ? `en ligne chez ${message.provider?.name}` : 'sur ton ordinateur'}
            {message.durationMs !== null && `, ${decimal(message.durationMs / 1000)} s`}
            {message.route && routes[message.route] && `. ${routes[message.route]}`}
          </p>
        )}
        {last && (
          <Button variant="quiet" onClick={() => onRetry()}>
            Recommencer la réponse
          </Button>
        )}
      </div>
    </>
  )
}

const LONG_WAIT_MS = 20_000

function Waiting({ thinking, online }: { thinking: boolean; online: string | null }) {
  const [long, setLong] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="text-soft">
      <p>{online ? `${online} ${thinking ? 'réfléchit' : 'prépare sa réponse'}…` : thinking ? 'Le modèle réfléchit…' : 'Le modèle se prépare…'}</p>
      {long && !thinking && !online && (
        <p className="mt-1">
          Le chargement prend d’habitude moins d’une minute. Au tout premier lancement, ou après une mise à jour d’Ollama ou du pilote
          graphique, il peut durer plusieurs minutes.
        </p>
      )}
    </div>
  )
}
