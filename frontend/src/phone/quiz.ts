import type { QuizAttempt, QuizAttemptSummary, QuizItem, QuizLevel, QuizQuestion } from '../lib/types'
import { course, inCourse, resource } from './content'
import type { AskedQuestion, Rows } from './rows'
import { by, groupBy, now, Refusal, shuffled, time, type Store } from './store'

export const LEVELS: QuizLevel[] = ['KNOWLEDGE', 'UNDERSTANDING', 'APPLICATION', 'REASONING']

export function questions(store: Store, courseId: string): QuizQuestion[] {
  return inCourse(store, 'quiz_question', courseId).flatMap(({ id, level, statement, choices, discarded }) => {
    const from = resource(store, id)
    return from ? [{ id, level, statement, choices, discarded, ...from }] : []
  })
}

/** Questions qui peuvent être posées. */
export const askable = (store: Store, courseId: string) => questions(store, courseId).filter((q) => !q.discarded)

/** Dernière réponse corrigée à chaque question. */
function lastAnswers(store: Store) {
  const corrected = store.all('quiz_answer').filter((a) => a.question_id && a.correct !== null && a.answered_at)
  return new Map(corrected.sort(by((a) => time(a.answered_at ?? ''))).map((a) => [a.question_id, a]))
}

/** Jamais posées d'abord, puis les plus anciennes. À égalité, au hasard. */
function byAge(store: Store, list: QuizQuestion[], last = lastAnswers(store)) {
  const answered = (q: QuizQuestion) => {
    const at = last.get(q.id)?.answered_at
    return at ? time(at) : null
  }
  return shuffled(list).sort(by(answered))
}

/** Pour un examen : celles de `given` en dernier. */
export const draw = (store: Store, courseId: string, levels: QuizLevel[], count: number, given: Set<string>) =>
  byAge(
    store,
    askable(store, courseId).filter((q) => levels.includes(q.level)),
  )
    .sort(by((q) => given.has(q.id)))
    .slice(0, count)

/** Question copiée au moment où elle est posée, avec ses choix mélangés. */
export const asked = ({ level, statement, choices, origin, edited, source }: QuizQuestion): AskedQuestion => ({
  level,
  statement,
  choices: shuffled(choices),
  origin,
  edited,
  source,
})

const right = ({ choices }: AskedQuestion) => choices.flatMap((c, i) => (c.correct ? [i] : []))

/** `chosen` nul : sans réponse, ce qui compte comme faux. */
export const solved = (question: AskedQuestion, chosen: number[] | null) =>
  chosen !== null && right(question).join() === [...chosen].sort((a, b) => a - b).join()

/** Rangs cochés sans doublon, dans l'ordre. Échoue si un choix n'existe pas. */
export function usable({ choices }: AskedQuestion, chosen: number[]): number[] {
  const sorted = [...new Set(chosen)].sort((a, b) => a - b)
  if (sorted.length === 0 || sorted.some((i) => !choices[i])) throw new Refusal('Ce choix n’existe pas.')
  return sorted
}

/** Un document absent de la copie n'a plus de lien. */
export function linked<S extends { documentId: string | null } | null>(store: Store, source: S): S {
  return source?.documentId && !store.get('document', source.documentId) ? { ...source, documentId: null } : source
}

/** Les réponses justes restent cachées tant que `correct` est nul. */
export function item(store: Store, number: number, questionId: string | null, q: AskedQuestion, chosen: number[] | null, correct: boolean | null): QuizItem {
  const shown = correct !== null
  return {
    number,
    questionId: questionId && store.get('quiz_question', questionId) ? questionId : null,
    level: q.level,
    statement: q.statement,
    multiple: right(q).length > 1,
    choices: q.choices.map((c) => ({ text: c.text, correct: shown ? c.correct : null, explanation: shown ? c.explanation : null })),
    chosen,
    correct,
    origin: q.origin,
    edited: q.edited,
    source: shown ? linked(store, q.source) : null,
  }
}

const answers = (store: Store, id: string) =>
  store
    .all('quiz_answer')
    .filter((a) => a.attempt_id === id)
    .sort(by((a) => a.number))

function find(store: Store, id: string) {
  const attempt = store.get('quiz_attempt', id)
  if (!attempt) throw new Refusal('Cette série n’existe pas ou a été abandonnée.', 404)
  return attempt
}

function open(store: Store, id: string) {
  const attempt = find(store, id)
  if (attempt.finished_at) throw new Refusal('Cette série est déjà terminée. Recharge la page.')
  return attempt
}

export function attempt(store: Store, id: string): QuizAttempt {
  const { course_id, immediate, started_at, finished_at } = find(store, id)
  return {
    id,
    courseId: course_id,
    immediate,
    startedAt: started_at,
    finishedAt: finished_at,
    items: answers(store, id).map((a) => item(store, a.number, a.question_id, a.content, a.chosen, a.correct)),
  }
}

function summaries(store: Store, courseId: string): QuizAttemptSummary[] {
  const byAttempt = groupBy(store.all('quiz_answer'), (a) => a.attempt_id)
  return store
    .all('quiz_attempt')
    .filter((t) => t.course_id === courseId)
    .sort(by((t) => -time(t.started_at)))
    .map((t) => {
      const list = byAttempt.get(t.id) ?? []
      return {
        id: t.id,
        immediate: t.immediate,
        startedAt: t.started_at,
        finishedAt: t.finished_at,
        total: list.length,
        answered: list.filter((a) => a.chosen).length,
        right: t.finished_at ? list.filter((a) => a.correct).length : 0,
      }
    })
}

export function overview(store: Store, courseId: string) {
  const available = askable(store, courseId)
  const last = lastAnswers(store)
  return {
    questions: Object.fromEntries(LEVELS.map((level) => [level, available.filter((q) => q.level === level).length])),
    mistakes: available.filter((q) => last.get(q.id)?.correct === false).length,
    attempts: summaries(store, courseId),
    writing: null,
  }
}

export interface Start {
  levels: QuizLevel[]
  count: number
  immediate: boolean
  mistakes: boolean
  attemptId?: string | null
}

export function start(store: Store, courseId: string, { levels, count, immediate, mistakes, attemptId }: Start): QuizAttempt {
  course(store, courseId)
  const last = lastAnswers(store)
  const again = attemptId ? new Set(answers(store, attemptId).map((a) => a.question_id)) : null
  const chosen = askable(store, courseId).filter(
    (q) => levels.includes(q.level) && (!mistakes || last.get(q.id)?.correct === false) && (!again || again.has(q.id)),
  )
  if (chosen.length === 0) throw new Refusal('Aucune question ne correspond à ce choix.')
  const id = crypto.randomUUID()
  store.put('quiz_attempt', { id, course_id: courseId, immediate, started_at: now(), finished_at: null })
  shuffled(byAge(store, chosen, last).slice(0, count)).forEach((question, index) =>
    store.put('quiz_answer', {
      attempt_id: id,
      number: index + 1,
      question_id: question.id,
      content: asked(question),
      chosen: null,
      correct: null,
      answered_at: null,
    }),
  )
  return attempt(store, id)
}

/** Une réponse corrigée ne se modifie jamais. */
export function answer(store: Store, id: string, number: number, chosen: number[]): QuizAttempt {
  const { immediate } = open(store, id)
  const row = store.get('quiz_answer', `${id}|${number}`)
  if (!row) throw new Refusal('Cette question n’est pas dans la série.', 404)
  if (row.correct !== null) throw new Refusal('Tu as déjà répondu à cette question. Recharge la page.')
  const sorted = usable(row.content, chosen)
  store.put('quiz_answer', { ...row, chosen: sorted, correct: immediate ? solved(row.content, sorted) : null, answered_at: now() })
  return attempt(store, id)
}

/** Une question sans réponse compte comme fausse. */
export function finish(store: Store, id: string): QuizAttempt {
  const row: Rows['quiz_attempt'] = open(store, id)
  for (const a of answers(store, id)) {
    if (a.correct === null) store.put('quiz_answer', { ...a, correct: solved(a.content, a.chosen), answered_at: a.answered_at ?? now() })
  }
  store.put('quiz_attempt', { ...row, finished_at: now() })
  return attempt(store, id)
}

/** Une série terminée reste dans l'historique. */
export function abandon(store: Store, id: string) {
  open(store, id)
  answers(store, id).forEach((a) => store.remove('quiz_answer', `${id}|${a.number}`))
  store.remove('quiz_attempt', id)
}
