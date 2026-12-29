import { localDay } from '../lib/format'
import type { Flashcard, Rating, ReviewQuestion, TodayReviews } from '../lib/types'
import { course, inCourse, resource } from './content'
import { addDays, daysBetween } from './days'
import { interval, replay, type Review } from './fsrs'
import type { Rows } from './rows'
import { by, groupBy, now, Refusal, time, type Store } from './store'

/** Nouvelles cartes par jour, tous cours réunis. Comme `studyhub.flashcards.new-per-day` du serveur. */
const NEW_PER_DAY = 20
const RATINGS: Rating[] = ['AGAIN', 'HARD', 'GOOD', 'EASY']

interface Card {
  view: Flashcard
  past: Review[]
  stability: number
  created: number
}

/** Révisions de chaque carte, des deux appareils, dans l'ordre. */
function history(store: Store) {
  const reviews = store.all('flashcard_review').sort(by((r) => time(r.reviewed_at)))
  return groupBy(reviews, (r) => r.flashcard_id)
}

function read(store: Store, row: Rows['flashcard'], reviews: Rows['flashcard_review'][] = []): Card | null {
  const from = resource(store, row.id)
  if (!from) return null
  const past = reviews.map((r) => ({ day: r.day, grade: r.rating }))
  // Recalculé à partir des révisions, et non lu dans la copie, qui ne connaît pas celles du téléphone.
  const schedule = replay(past)
  return {
    view: {
      id: row.id,
      question: row.question,
      answer: row.answer,
      explanation: row.explanation,
      status: row.status,
      ...from,
      dueOn: schedule?.dueOn ?? null,
      reviews: past.length,
    },
    past,
    stability: schedule?.memory.stability ?? 0,
    created: time(store.get('learning_resource', row.id)?.created_at ?? ''),
  }
}

export function flashcards(store: Store, courseId: string): Flashcard[] {
  const reviews = history(store)
  return inCourse(store, 'flashcard', courseId).flatMap((row) => read(store, row, reviews.get(row.id))?.view ?? [])
}

/** Cartes révisables : gardées, dans une matière qui n'est pas archivée. */
function active(store: Store): Card[] {
  const reviews = history(store)
  return store.all('flashcard').flatMap((row) => {
    if (row.status !== 'KEPT') return []
    const card = read(store, row, reviews.get(row.id))
    const subject = card && store.get('course', card.view.courseId)?.subject_id
    return card && subject && store.get('subject', subject)?.archived_at === null ? [card] : []
  })
}

/** Avec, pour chaque bouton, le nombre de jours avant la prochaine révision. */
function question({ view, past }: Card, day: string): ReviewQuestion {
  const days = [1, 2, 3, 4].map((grade) => {
    const schedule = replay([...past, { day, grade }])
    return schedule ? interval(schedule.memory, grade) : 0
  })
  return { card: view, days: days as ReviewQuestion['days'] }
}

/** `courseId` nul : tous les cours. `extra` : nouvelles cartes demandées en plus de la part du jour. */
export function today(store: Store, courseId: string | null, day: string, extra: number): TodayReviews {
  if (courseId) course(store, courseId)
  const all = active(store)
  const cards = all.filter((c) => !courseId || c.view.courseId === courseId)
  // La part du jour vaut pour tous les cours ensemble.
  const started = all.filter((c) => c.past[0]?.day === day).length
  const due = cards
    .filter((c) => c.view.dueOn && c.view.dueOn <= day)
    .sort(
      by(
        (c) => c.view.dueOn,
        (c) => c.stability,
        (c) => c.view.id,
      ),
    )
  const fresh = cards
    .filter((c) => !c.view.dueOn)
    .sort(
      by(
        (c) => c.created,
        (c) => c.view.id,
      ),
    )
  const offered = fresh.slice(0, Math.max(0, NEW_PER_DAY - started) + extra)
  return {
    questions: [...due, ...offered].map((c) => question(c, day)),
    waiting: fresh.length - offered.length,
    reviewed: cards.filter((c) => c.past.some((r) => r.day === day)).length,
    next:
      cards
        .flatMap((c) => (c.view.dueOn && c.view.dueOn > day ? [c.view.dueOn] : []))
        .sort()
        .at(0) ?? null,
  }
}

/** `number` : rang attendu de cette révision. Un double appui est refusé. */
export function review(store: Store, id: string, input: { number: number; day: string; rating: Rating }): ReviewQuestion {
  const row = store.get('flashcard', id)
  if (!row) throw new Refusal('Cette carte n’existe pas ou a été supprimée.', 404)
  if (row.status !== 'KEPT') throw new Refusal('Garde d’abord cette carte pour la réviser.')
  const reviews = store.all('flashcard_review').filter((r) => r.flashcard_id === id)
  if (reviews.length !== input.number - 1) throw new Refusal('Cette carte a déjà été révisée ailleurs. Recharge la page.')
  // Toujours après la précédente, même si l'horloge de l'autre appareil avance.
  const last = Math.max(0, ...reviews.map((r) => time(r.reviewed_at)))
  const reviewedAt = last >= Date.now() ? new Date(last + 1).toISOString() : now()
  store.put('flashcard_review', { flashcard_id: id, rating: RATINGS.indexOf(input.rating) + 1, day: input.day, reviewed_at: reviewedAt })
  const card = read(store, row, history(store).get(id))
  if (!card) throw new Refusal('Cette carte n’existe pas ou a été supprimée.', 404)
  return question(card, input.day)
}

/** Cartes gardées de chaque cours. Un cours sans carte gardée est absent. */
export function cardsByCourse(store: Store, day: string) {
  return new Map(
    [...groupBy(active(store), (c) => c.view.courseId)].map(([courseId, cards]) => [
      courseId,
      {
        cards: cards.length,
        fresh: cards.filter((c) => !c.view.dueOn).length,
        due: cards.filter((c) => c.view.dueOn && c.view.dueOn <= day).length,
        /** En retard de plus de sept jours. */
        late: cards.filter((c) => c.view.dueOn && daysBetween(c.view.dueOn, day) > 7).length,
        lastReview:
          cards
            .flatMap((c) => c.past.map((r) => r.day))
            .sort()
            .at(-1) ?? null,
      },
    ]),
  )
}

/** Cartes prévues d'aujourd'hui à `days` jours. Les retards comptent pour aujourd'hui. */
export function planned(store: Store, day: string, days: number) {
  const until = addDays(day, days - 1)
  const due = active(store).flatMap(({ view: { dueOn, courseId } }) =>
    dueOn && dueOn <= until ? [{ day: dueOn > day ? dueOn : day, courseId }] : [],
  )
  return [...groupBy(due, (d) => `${d.day}|${d.courseId}`).values()]
    .flatMap((list) => (list[0] ? [{ ...list[0], cards: list.length }] : []))
    .sort(
      by(
        (d) => d.day,
        (d) => -d.cards,
      ),
    )
}

export const thisDay = () => localDay(new Date())
