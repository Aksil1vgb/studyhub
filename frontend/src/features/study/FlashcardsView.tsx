import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { Menu } from '../../components/Menu'
import { LoadError, Loading } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { count, localDay, longDay } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { Flashcard } from '../../lib/types'
import { CardDialog } from './CardDialog'
import { SourceDetails } from './SourceDetails'
import { useDeleteCard, useFlashcards, useSortCards, useToday, type Cards } from './study'
import { WriteButton, WritingDialog, WritingProgress } from './Writing'

export function FlashcardsView({ courseId }: { courseId: string }) {
  const cards = useFlashcards(courseId)
  if (cards.isPending) return <Loading />
  if (cards.isError) return <LoadError error={cards.error} retry={() => void cards.refetch()} />
  return <Content courseId={courseId} {...cards.data} />
}

function Content({ courseId, cards, writing }: { courseId: string } & Cards) {
  const [dialog, setDialog] = useState<'write' | 'add' | Flashcard | null>(null)
  const [showRejected, setShowRejected] = useState(false)
  const sort = useSortCards(courseId)
  const remove = useDeleteCard()
  const due = useToday(courseId).data?.questions.length ?? 0
  const close = () => setDialog(null)
  const proposed = cards.filter((c) => c.status === 'PROPOSED')
  const kept = cards.filter((c) => c.status === 'KEPT')
  const rejected = cards.filter((c) => c.status === 'REJECTED')
  const failure = sort.error ?? remove.error

  return (
    <div>
      {due > 0 && (
        <p className="mb-6 max-w-3xl rounded-lg bg-panel px-4 py-3">
          {count(due, 'carte de ce cours est', 'cartes de ce cours sont')} à réviser aujourd’hui.{' '}
          <Link to={`/revisions?cours=${courseId}`} className="text-primary underline underline-offset-4">
            Réviser ce cours
          </Link>
        </p>
      )}
      <div className="mb-6 flex flex-wrap gap-2">
        <WriteButton label="Proposer des cartes" primary={cards.length === 0} disabled={writing?.running ?? false} onClick={() => setDialog('write')} />
        {!phone && (
          <Button onClick={() => setDialog('add')}>
            <Plus size={18} aria-hidden /> Nouvelle carte
          </Button>
        )}
      </div>
      <WritingProgress courseId={courseId} material="flashcards" job={writing} />
      {failure && (
        <p role="alert" className="mb-6 text-danger">
          {errorMessage(failure)}
        </p>
      )}
      {cards.length === 0 && !writing?.running && (
        <p className="max-w-prose text-soft">
          Ce cours n’a pas encore de cartes. {phone ? 'Prépare-les sur l’ordinateur, puis mets tes cours à jour.' : 'L’IA locale peut t’en proposer d’après tes documents validés, et tu peux écrire les tiennes.'}
        </p>
      )}
      <div className="max-w-3xl space-y-10">
        {proposed.length > 0 && phone && (
          <p className="text-soft">{count(proposed.length, 'carte proposée attend', 'cartes proposées attendent')} ton tri sur l’ordinateur.</p>
        )}
        {proposed.length > 0 && !phone && (
          <section aria-labelledby="cartes-a-trier">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="cartes-a-trier" className="text-xl font-semibold">
                À trier ({proposed.length})
              </h2>
              <Button disabled={sort.isPending} onClick={() => sort.mutate({ ids: proposed.map((c) => c.id), keep: true })}>
                Tout garder
              </Button>
            </div>
            <p className="mt-1 max-w-prose text-soft">Vérifie chaque carte avec son passage. Seules celles que tu gardes entrent dans tes révisions.</p>
            <ul className="divide-y divide-line">
              {proposed.map((card) => (
                <li key={card.id} className="space-y-2 py-4">
                  <h3 className="font-semibold whitespace-pre-wrap wrap-anywhere">{card.question}</h3>
                  <Answer card={card} />
                  <div className="-ml-3 flex flex-wrap">
                    <Button variant="quiet" className="px-3! text-primary!" disabled={sort.isPending} onClick={() => sort.mutate({ ids: [card.id], keep: true })}>
                      Garder
                    </Button>
                    <Button variant="quiet" className="px-3!" onClick={() => setDialog(card)}>
                      Modifier
                    </Button>
                    <Button variant="quiet" className="px-3!" disabled={sort.isPending} onClick={() => sort.mutate({ ids: [card.id], keep: false })}>
                      Écarter
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {kept.length > 0 && (
          <section aria-labelledby="cartes-gardees">
            <h2 id="cartes-gardees" className="mb-1 text-xl font-semibold">
              Mes cartes ({kept.length})
            </h2>
            <ul className="divide-y divide-line">
              {kept.map((card) => (
                <li key={card.id} className="flex items-start gap-3 py-3">
                  {/* La réponse reste repliée : relire la question est déjà une occasion de chercher. */}
                  <details className="min-w-0 flex-1">
                    <summary className="cursor-pointer rounded-md">
                      <span className="font-medium wrap-anywhere">{card.question}</span>
                      <span className="block text-sm text-soft">{dueText(card)}</span>
                    </summary>
                    <div className="mt-3 space-y-2">
                      <Answer card={card} />
                    </div>
                  </details>
                  <Menu
                    label={`Actions pour la carte « ${card.question} »`}
                    items={[
                      { label: 'Modifier', onSelect: () => setDialog(card) },
                      { label: 'Supprimer', danger: true, disabled: remove.isPending, onSelect: () => remove.mutate(card.id) },
                    ]}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        {rejected.length > 0 && !phone && (
          <div>
            <Button variant="quiet" className="-ml-3" aria-expanded={showRejected} onClick={() => setShowRejected(!showRejected)}>
              {showRejected ? 'Masquer' : 'Afficher'} {count(rejected.length, 'carte écartée', 'cartes écartées')}
            </Button>
            {showRejected && (
              <ul className="divide-y divide-line">
                {rejected.map((card) => (
                  <li key={card.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 text-soft wrap-anywhere">{card.question}</span>
                    <Button variant="quiet" disabled={sort.isPending} onClick={() => sort.mutate({ ids: [card.id], keep: true })}>
                      Reprendre
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {dialog === 'write' && <WritingDialog courseId={courseId} material="flashcards" again={cards.length > 0} onClose={close} />}
      {dialog !== null && dialog !== 'write' && <CardDialog courseId={courseId} card={dialog === 'add' ? null : dialog} onClose={close} />}
    </div>
  )
}

/** Réponse, explication et origine : tout ce qui ne se montre qu'après avoir cherché. */
export function Answer({ card }: { card: Flashcard }) {
  return (
    <>
      <p className="whitespace-pre-wrap wrap-anywhere">{card.answer}</p>
      {card.explanation && (
        <p className="text-soft whitespace-pre-wrap wrap-anywhere">{card.explanation}</p>
      )}
      <SourceDetails {...card} />
    </>
  )
}

function dueText({ dueOn }: Flashcard): string {
  if (!dueOn) return 'Jamais révisée'
  return dueOn <= localDay(new Date()) ? 'À réviser aujourd’hui' : `Prochaine révision le ${longDay(dueOn)}`
}
