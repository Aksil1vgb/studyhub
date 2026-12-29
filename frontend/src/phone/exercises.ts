import type { CorrectionKind, Exercise, ExerciseAttempt, ExerciseDifficulty, ExerciseLine, ExerciseResult, ExerciseSolution } from '../lib/types'
import { inCourse, resource, source } from './content'
import type { GivenExercise, Rows } from './rows'
import { by, now, Refusal, shuffled, time, type Store } from './store'

export const SCORES: Record<ExerciseResult, number> = { SOLVED: 1, PARTLY: 0.5, FAILED: 0 }

type Row = Rows['exercise']

/** Qui a écrit la correction. Nul sans correction. */
function correctionKind(store: Store, e: Row): CorrectionKind | null {
  if (store.get('exercise_correction', e.id)) return 'TEACHER'
  if (!e.solution) return null
  return e.guide_origin === 'AI' || e.guide_origin === 'COMPUTED' ? e.guide_origin : 'USER'
}

const solution = (store: Store, e: Row): ExerciseSolution => ({
  method: e.method,
  solution: e.solution,
  mistakes: e.mistakes,
  origin: e.guide_origin,
  teacher: source(store, store.get('exercise_correction', e.id)),
})

const attemptView = (a: Rows['exercise_attempt']): ExerciseAttempt => ({
  id: a.id,
  answer: a.answer,
  hintSeen: a.hint_seen,
  review: a.review,
  startedAt: a.started_at,
  revealedAt: a.revealed_at,
  result: a.result,
  finishedAt: a.finished_at,
})

/** L'essai en cours d'abord, même commencé avant un essai fini sur l'autre appareil, puis du plus récent au plus ancien. */
const attempts = (store: Store, id: string) =>
  store
    .all('exercise_attempt')
    .filter((a) => a.exercise_id === id)
    .sort(
      by(
        (a) => a.finished_at !== null,
        (a) => -time(a.started_at),
        // Un même essai fini des deux côtés en donne deux.
        (a) => -time(a.finished_at ?? ''),
      ),
    )

export function exercises(store: Store, courseId: string): ExerciseLine[] {
  return inCourse(store, 'exercise', courseId).flatMap((e) => {
    const from = resource(store, e.id)
    const last = attempts(store, e.id)[0]
    if (!from) return []
    return {
      id: e.id,
      title: e.title,
      difficulty: e.difficulty,
      notions: e.notions,
      correction: correctionKind(store, e),
      origin: from.origin,
      document: from.source?.title ?? null,
      page: from.source?.pageStart ?? null,
      discarded: e.discarded,
      started: last !== undefined && last.result === null,
      lastResult: last?.result ?? null,
      lastAt: last ? (last.finished_at ?? last.started_at) : null,
    }
  })
}

function find(store: Store, id: string): Row {
  const row = store.get('exercise', id)
  if (!row) throw new Refusal('Cet exercice n’existe pas ou a été supprimé.', 404)
  return row
}

/** L'indice et la correction restent cachés tant qu'ils ne sont pas demandés. */
export function exercise(store: Store, id: string): Exercise {
  const e = find(store, id)
  const from = resource(store, id)
  if (!from) throw new Refusal('Cet exercice n’existe pas ou a été supprimé.', 404)
  const list = attempts(store, id)
  const revealed = Boolean(list[0]?.revealed_at)
  return {
    id,
    title: e.title,
    statement: e.statement,
    difficulty: e.difficulty,
    notions: e.notions,
    ...from,
    discarded: e.discarded,
    hasHint: e.hint !== '',
    correction: correctionKind(store, e),
    hint: (list[0]?.hint_seen || revealed) && e.hint ? e.hint : null,
    solution: revealed ? solution(store, e) : null,
    attempts: list.map(attemptView),
    guiding: null,
    reviewing: null,
  }
}

/** Essai en cours, commencé au besoin. */
function open(store: Store, id: string): Rows['exercise_attempt'] {
  find(store, id)
  const started = attempts(store, id).find((a) => !a.finished_at)
  if (started) return { ...started, base: started.base ?? started.answer }
  return {
    id: crypto.randomUUID(),
    exercise_id: id,
    answer: '',
    hint_seen: false,
    review: null,
    started_at: now(),
    revealed_at: null,
    result: null,
    finished_at: null,
  }
}

export function writeAnswer(store: Store, id: string, answer: string) {
  const attempt = open(store, id)
  if (attempt.revealed_at) throw new Refusal('La correction est affichée : ta réponse ne change plus.')
  store.put('exercise_attempt', { ...attempt, answer })
}

export function hint(store: Store, id: string): Exercise {
  if (!find(store, id).hint) throw new Refusal('Cet exercice n’a pas d’indice.')
  store.put('exercise_attempt', { ...open(store, id), hint_seen: true })
  return exercise(store, id)
}

/** Affiche la correction. La réponse ne change plus ensuite. */
export function reveal(store: Store, id: string): Exercise {
  if (!correctionKind(store, find(store, id))) throw new Refusal('Cet exercice n’a pas encore de correction.')
  const attempt = open(store, id)
  store.put('exercise_attempt', { ...attempt, revealed_at: attempt.revealed_at ?? now() })
  return exercise(store, id)
}

export function finish(store: Store, id: string, result: ExerciseResult): Exercise {
  const attempt = open(store, id)
  if (!attempt.revealed_at) throw new Refusal('Compare d’abord ta réponse avec la correction.')
  store.put('exercise_attempt', { ...attempt, result, finished_at: now() })
  return exercise(store, id)
}

export function restart(store: Store, id: string): Exercise {
  store.put('exercise_attempt', open(store, id))
  return exercise(store, id)
}

/** Une correction inventée avec son énoncé est trop souvent fausse pour noter un examen, sauf si la personne l'a reprise. */
export const examinable = (store: Store, courseId: string) =>
  inCourse(store, 'exercise', courseId).filter(
    (e) => !e.discarded && correctionKind(store, e) && !(store.get('learning_resource', e.id)?.origin === 'AI' && e.guide_origin === 'AI'),
  )

/** Ceux de `given` en dernier. Sinon les jamais essayés d'abord, puis les plus anciens. À égalité, au hasard. */
export function draw(store: Store, courseId: string, difficulty: ExerciseDifficulty | null, count: number, given: Set<string>): GivenExercise[] {
  const tried = (e: Row) => {
    const last = attempts(store, e.id)[0]
    return last ? time(last.started_at) : null
  }
  return shuffled(examinable(store, courseId).filter((e) => !difficulty || e.difficulty === difficulty))
    .sort(by((e) => given.has(e.id), tried))
    .slice(0, count)
    .flatMap((e) => {
      const from = resource(store, e.id)
      if (!from) return []
      const { origin, edited, source: statementSource } = from
      const { id: exerciseId, title, statement } = e
      return { exerciseId, title, statement, difficulty: e.difficulty, origin, edited, source: statementSource, solution: solution(store, e) }
    })
}
