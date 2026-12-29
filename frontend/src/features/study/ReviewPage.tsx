import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Button } from '../../components/Button'
import { Empty, LoadError, Loading, Page } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { count, longDay } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { Rating, ReviewQuestion } from '../../lib/types'
import { useStudyTime } from '../activity/activity'
import { useCourses } from '../courses/courses'
import { CardDialog } from './CardDialog'
import { Answer } from './FlashcardsView'
import { delay, nextQueue, ratings, useReview, useSession, useToday } from './study'

/** Nouvelles cartes ajoutées à la demande. */
const MORE = 10

export function ReviewPage() {
  const [params] = useSearchParams()
  const courseId = params.get('cours')
  return <Reviews key={courseId} courseId={courseId} />
}

function Reviews({ courseId }: { courseId: string | null }) {
  const [run, setRun] = useState(0)
  const session = useSession(courseId, run, run === 0 ? 0 : MORE)
  return (
    <Page title="Révisions du jour">
      {courseId && (
        <p className="-mt-5 mb-8 text-soft">
          <Link to="/revisions" className="text-primary underline underline-offset-4">
            Réviser tous les cours
          </Link>
        </p>
      )}
      {session.isError ? (
        <LoadError error={session.error} retry={() => void session.refetch()} />
      ) : !session.data || session.isFetching ? (
        <Loading />
      ) : (
        <Session key={run} courseId={courseId} questions={session.data.questions} onMore={() => setRun(run + 1)} />
      )}
    </Page>
  )
}

function Session({ courseId, questions, onMore }: { courseId: string | null; questions: ReviewQuestion[]; onMore: () => void }) {
  const [queue, setQueue] = useState(questions)
  const [current] = queue
  if (!current) return <Finished courseId={courseId} onMore={onMore} />
  return (
    <>
      <p className="mb-6 text-soft">{count(queue.length, 'carte restante', 'cartes restantes')}</p>
      <Question
        // Une carte oubliée qui revient seule doit cacher à nouveau sa réponse.
        key={`${current.card.id}-${current.card.reviews}`}
        question={current}
        onRated={(updated, rating) => setQueue((q) => nextQueue(q, updated, rating))}
        onEdited={(card) => setQueue(([first, ...rest]) => (first ? [{ ...first, card }, ...rest] : rest))}
      />
    </>
  )
}

interface QuestionProps {
  question: ReviewQuestion
  onRated: (updated: ReviewQuestion, rating: Rating) => void
  onEdited: (card: ReviewQuestion['card']) => void
}

function Question({ question: { card, days }, onRated, onEdited }: QuestionProps) {
  const [shown, setShown] = useState(false)
  const [editing, setEditing] = useState(false)
  const courses = useCourses().data
  const review = useReview()
  const reveal = useRef<HTMLButtonElement>(null)
  const answer = useRef<HTMLDivElement>(null)
  useStudyTime(card.courseId)

  const rate = (rating: Rating) => {
    if (!review.isPending) review.mutate({ card, rating }, { onSuccess: (updated) => onRated(updated, rating) })
  }
  const rateRef = useRef(rate)
  useEffect(() => {
    rateRef.current = rate
  })

  // Le clavier suffit : Entrée montre la réponse, puis 1 à 4 donne la note.
  useEffect(() => (shown ? answer.current : reveal.current)?.focus({ preventScroll: true }), [shown])
  useEffect(() => {
    if (!shown || editing) return
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return
      // Position de la touche et non son caractère : sur un clavier français, les chiffres demandent Majuscule.
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(event.code)?.[1]
      const rating = digit && ratings[Number(digit) - 1]
      if (rating) rateRef.current(rating.value)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [shown, editing])

  return (
    <article className="max-w-2xl">
      <p className="mb-2 text-sm text-soft">{courses?.find((c) => c.id === card.courseId)?.title}</p>
      <h2 className="text-2xl leading-snug font-semibold whitespace-pre-wrap wrap-anywhere">{card.question}</h2>
      {!shown ? (
        <div className="mt-8 space-y-4">
          <p className="text-soft">Cherche la réponse de mémoire avant de la regarder.</p>
          <Button ref={reveal} variant="primary" onClick={() => setShown(true)}>
            Voir la réponse
          </Button>
        </div>
      ) : (
        <>
          <div ref={answer} tabIndex={-1} className="mt-6 space-y-3 border-t border-line pt-6 text-lg outline-none">
            <Answer card={card} />
          </div>
          <fieldset className="mt-10">
            <legend className="mb-3 font-medium">T’en souvenais-tu ?</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ratings.map(({ value, label }, index) => (
                <button
                  key={value}
                  type="button"
                  disabled={review.isPending}
                  aria-keyshortcuts={String(index + 1)}
                  onClick={() => rate(value)}
                  className="rounded-md border border-line px-3 py-2.5 hover:bg-hover disabled:opacity-50"
                >
                  <span className="block font-medium">{label}</span>{' '}
                  <span className="block text-sm text-soft">{delay(days[index] ?? 0)}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <p className="mt-3 text-sm text-soft">
            Sous chaque bouton, le jour où la carte reviendra.<span className="max-sm:hidden"> Au clavier, utilise les touches 1 à 4.</span>
          </p>
          {review.isError && (
            <p role="alert" className="mt-4 text-danger">
              {errorMessage(review.error)}
            </p>
          )}
          {!phone && (
            <Button variant="quiet" className="mt-6 -ml-3.5" onClick={() => setEditing(true)}>
              Modifier cette carte
            </Button>
          )}
          {editing && <CardDialog courseId={card.courseId} card={card} onClose={() => setEditing(false)} onSaved={onEdited} />}
        </>
      )}
    </article>
  )
}

/** Uniquement des nombres constatés. */
function Finished({ courseId, onMore }: { courseId: string | null; onMore: () => void }) {
  const today = useToday(courseId)
  if (today.isError) return <LoadError error={today.error} retry={() => void today.refetch()} />
  if (today.isPending || today.isFetching) return <Loading />
  const { reviewed, waiting, next } = today.data
  if (reviewed === 0 && waiting === 0 && !next) {
    return (
      <Empty
        title="Aucune carte à réviser"
        action={
          <Link to={courseId ? `/cours/${courseId}/flashcards` : '/cours'} className="text-primary underline underline-offset-4">
            {courseId ? 'Voir les flashcards de ce cours' : 'Choisir un cours'}
          </Link>
        }
      >
        Les cartes que tu gardes dans la partie Flashcards d’un cours apparaissent ici, le jour où il faut les revoir.
      </Empty>
    )
  }
  return (
    <div className="max-w-xl space-y-4">
      <h2 className="text-xl font-semibold">{reviewed > 0 ? 'C’est fini pour aujourd’hui' : 'Rien à réviser aujourd’hui'}</h2>
      {reviewed > 0 && <p>{count(reviewed, 'carte révisée', 'cartes révisées')} aujourd’hui.</p>}
      {next && <p>Prochaine révision le {longDay(next)}.</p>}
      {waiting > 0 && (
        <>
          <p className="text-soft">
            {count(waiting, 'nouvelle carte attend', 'nouvelles cartes attendent')} les prochains jours. Chaque nouvelle carte revient plusieurs fois :
            mieux vaut en commencer peu à la fois.
          </p>
          <Button onClick={onMore}>{waiting > MORE ? `Apprendre ${MORE} cartes de plus` : 'Apprendre ces cartes maintenant'}</Button>
        </>
      )}
    </div>
  )
}
