import type { Exam, ExamPool, ExamSummary, ExerciseDifficulty, ExerciseResult, QuizLevel, Skill } from '../lib/types'
import { courses } from './content'
import { draw as drawExercises, examinable, SCORES } from './exercises'
import { asked, askable, draw as drawQuestions, item as questionView, LEVELS, linked, solved, usable } from './quiz'
import type { AskedQuestion, GivenExercise, Rows } from './rows'
import { by, groupBy, now, Refusal, shuffled, time, type Store } from './store'

const EXERCISE_POINTS = 5
/** En dessous de cette part des points, un cours est conseillé à la révision. */
const WEAK = 0.6
/** Temps laissé à une dernière réponse envoyée juste avant la fin. */
const GRACE_MS = 5000
const SKILLS: Skill[] = [...LEVELS, 'EXERCISE']

type Item = Rows['exam_item']

const question = (item: Item) => (item.kind === 'QUESTION' ? (item.content as AskedQuestion) : null)
const exercise = (item: Item) => (item.kind === 'EXERCISE' ? (item.content as GivenExercise) : null)
const total = (item: Item) => (item.kind === 'QUESTION' ? 1 : EXERCISE_POINTS)
const points = (item: Item) => (item.score ?? 0) * total(item)
export const skill = (item: Item): Skill => question(item)?.level ?? 'EXERCISE'
export const title = (item: Item) => question(item)?.statement ?? exercise(item)?.title ?? ''
const sum = (items: Item[], value: (item: Item) => number) => items.reduce((all, item) => all + value(item), 0)

const deadline = (exam: Rows['exam']) => time(exam.started_at) + exam.minutes * 60_000

export const examItems = (store: Store, id: string) =>
  store
    .all('exam_item')
    .filter((i) => i.exam_id === id)
    .sort(by((i) => i.number))

const pending = (exam: Rows['exam'], items: Item[]) => (exam.finished_at ? items.filter((i) => i.score === null).length : 0)

/** Note sur 20, au dixième. Nulle tant que tout n'est pas évalué. */
const grade = (exam: Rows['exam'], items: Item[]) =>
  !exam.finished_at || pending(exam, items) > 0 ? null : Math.round((sum(items, points) * 200) / sum(items, total)) / 10

/** Au moins la moyenne. */
export const passed = (exam: Rows['exam'], items: Item[]) => grade(exam, items) !== null && sum(items, points) * 2 >= sum(items, total)

function summary(exam: Rows['exam'], items: Item[]): ExamSummary {
  const questions = items.filter((i) => i.kind === 'QUESTION').length
  return {
    id: exam.id,
    title: exam.title,
    minutes: exam.minutes,
    startedAt: exam.started_at,
    finishedAt: exam.finished_at,
    secondsLeft: exam.finished_at ? null : Math.max(0, Math.floor((deadline(exam) - Date.now()) / 1000)),
    questions,
    exercises: items.length - questions,
    answered: items.filter((i) => (i.kind === 'QUESTION' ? i.chosen : i.answer.trim())).length,
    grade: grade(exam, items),
    pending: pending(exam, items),
  }
}

function find(store: Store, id: string) {
  const exam = store.get('exam', id)
  if (!exam) throw new Refusal('Cet examen n’existe pas ou a été supprimé.', 404)
  return exam
}

function findItem(store: Store, id: string, number: number) {
  const item = store.get('exam_item', `${id}|${number}`)
  if (!item) throw new Refusal('Cette question n’est pas dans l’examen.', 404)
  return item
}

function itemView(store: Store, item: Item, finished: boolean): Exam['items'][number] {
  const base = { number: item.number, courseId: known(store, item), course: item.course, answer: item.answer }
  const asking = question(item)
  if (asking) {
    const correct = finished ? item.score === 1 : null
    return { ...base, question: questionView(store, item.number, item.question_id, asking, item.chosen, correct), exercise: null, result: null }
  }
  const given = item.content as GivenExercise
  return {
    ...base,
    question: null,
    exercise: {
      exerciseId: item.exercise_id && store.get('exercise', item.exercise_id) ? item.exercise_id : null,
      title: given.title,
      statement: given.statement,
      difficulty: given.difficulty,
      origin: given.origin,
      edited: given.edited,
      source: finished ? linked(store, given.source) : null,
      solution: finished ? { ...given.solution, teacher: linked(store, given.solution.teacher) } : null,
    },
    result: (Object.keys(SCORES) as ExerciseResult[]).find((r) => SCORES[r] === item.score) ?? null,
  }
}

const known = (store: Store, { course_id }: Item) => (course_id && store.get('course', course_id) ? course_id : null)

export function exam(store: Store, id: string): Exam {
  const row = find(store, id)
  const items = examItems(store, id)
  const finished = row.finished_at !== null
  const scored = items.filter((i) => finished && i.score !== null)
  return {
    summary: summary(row, items),
    points: sum(items, points),
    total: sum(items, total),
    courses: [...groupBy(scored, (i) => known(store, i) ?? i.course).values()].map((list) => {
      const [got, max] = [sum(list, points), sum(list, total)]
      return { courseId: list[0] ? known(store, list[0]) : null, title: list[0]?.course ?? '', points: got, total: max, weak: got < WEAK * max }
    }),
    skills: SKILLS.flatMap((s) => {
      const list = scored.filter((i) => skill(i) === s)
      return list.length ? [{ skill: s, points: sum(list, points), total: sum(list, total) }] : []
    }),
    items: items.map((i) => itemView(store, i, finished)),
  }
}

export const exams = (store: Store): ExamSummary[] =>
  store
    .all('exam')
    .sort(by((e) => -time(e.started_at)))
    .map((e) => summary(e, examItems(store, e.id)))

/** Ce qu'un examen peut contenir. Un cours sans question ni exercice est absent. */
export function pool(store: Store): ExamPool[] {
  const counted = <K extends string>(keys: K[]) =>
    Object.fromEntries([...groupBy(keys, (k) => k)].map(([key, list]) => [key, list.length])) as Partial<Record<K, number>>
  return courses(store).flatMap(({ id, title: name, subjectId }) => {
    const levels = askable(store, id).map((q) => q.level)
    const difficulties = examinable(store, id).map((e) => e.difficulty)
    if (!levels.length && !difficulties.length) return []
    const rated = difficulties.filter((d) => d !== null)
    return { courseId: id, title: name, subjectId, questions: counted(levels), exercises: counted(rated), unrated: difficulties.length - rated.length }
  })
}

export interface ExamRequest {
  title: string
  courseIds: string[]
  questions: number
  levels: QuizLevel[]
  exercises: number
  difficulty: ExerciseDifficulty | null
  minutes: number
  shuffled: boolean
}

type NewItem = Pick<Item, 'kind' | 'course_id' | 'question_id' | 'exercise_id' | 'course' | 'content'>

/** Le chronomètre part tout de suite. */
export function startExam(store: Store, request: ExamRequest): Exam {
  if (store.all('exam').some((e) => !e.finished_at)) throw new Refusal('Un examen est déjà en cours. Termine-le ou abandonne-le d’abord.')
  if (!request.title.trim()) throw new Refusal('Donne un titre.')
  if (!request.courseIds.length) throw new Refusal('Choisis au moins un cours.')
  if (!(request.minutes >= 1 && request.minutes <= 600)) throw new Refusal('La durée va de 1 minute à 10 heures.')
  if (!(request.questions >= 0 && request.questions <= 60)) throw new Refusal('60 questions au maximum.')
  if (!(request.exercises >= 0 && request.exercises <= 10)) throw new Refusal('10 exercices au maximum.')
  // Au hasard, pour que le même cours ne soit pas toujours le mieux servi.
  const chosen = shuffled(courses(store).filter((c) => request.courseIds.includes(c.id)))
  const given = new Set(store.all('exam_item').flatMap((i) => i.question_id ?? i.exercise_id ?? []))
  const items: NewItem[] = [
    ...gather(request.questions, request.shuffled, 'question', () =>
      chosen.map((c) =>
        drawQuestions(store, c.id, request.levels, request.questions, given).map((q) => ({
          kind: 'QUESTION' as const,
          course_id: c.id,
          question_id: q.id,
          exercise_id: null,
          course: c.title,
          content: asked(q),
        })),
      ),
    ),
    ...gather(request.exercises, request.shuffled, 'exercice', () =>
      chosen.map((c) =>
        drawExercises(store, c.id, request.difficulty, request.exercises, given).map((e) => ({
          kind: 'EXERCISE' as const,
          course_id: c.id,
          question_id: null,
          exercise_id: e.exerciseId,
          course: c.title,
          content: e,
        })),
      ),
    ),
  ]
  if (!items.length) throw new Refusal('Demande au moins une question ou un exercice.')
  const id = crypto.randomUUID()
  store.put('exam', { id, title: request.title.trim(), minutes: request.minutes, started_at: now(), finished_at: null })
  items.forEach((item, index) =>
    store.put('exam_item', { ...item, exam_id: id, number: index + 1, chosen: null, answer: '', score: null, evaluated_at: null }),
  )
  return exam(store, id)
}

/** Un par cours à tour de rôle, jusqu'à `count`. Mélangés, ou regroupés par cours. */
function gather(count: number, mixed: boolean, word: string, drawn: () => NewItem[][]): NewItem[] {
  if (count === 0) return []
  const available = drawn()
  const found = available.reduce((n, list) => n + list.length, 0)
  if (found < count) {
    throw new Refusal(`Ces choix ne donnent que ${found} ${word}${found > 1 ? 's' : ''} sur ${count}. Diminue le nombre ou ajoute un cours.`)
  }
  const gathered = new Set<NewItem>()
  for (let round = 0; gathered.size < count; round++) {
    for (const list of available) {
      const next = list[round]
      if (next && gathered.size < count) gathered.add(next)
    }
  }
  return mixed ? shuffled([...gathered]) : available.flat().filter((i) => gathered.has(i))
}

/** `chosen` vide efface la réponse d'une question. */
export function answerExam(store: Store, id: string, number: number, input: { chosen?: number[] | null; answer?: string | null }): Exam {
  const row = find(store, id)
  if (row.finished_at || Date.now() > deadline(row) + GRACE_MS) {
    throw new Refusal('L’examen est terminé : cette réponse n’a pas été enregistrée. Recharge la page.')
  }
  const item = findItem(store, id, number)
  const asking = question(item)
  if (asking) store.put('exam_item', { ...item, chosen: input.chosen?.length ? usable(asking, input.chosen) : null })
  else store.put('exam_item', { ...item, answer: input.answer ?? '' })
  return exam(store, id)
}

/** Corrige les questions. Sans effet sur un examen déjà terminé. */
export function finishExam(store: Store, id: string): Exam {
  const row = find(store, id)
  if (!row.finished_at) {
    const end = new Date(Math.min(Date.now(), deadline(row))).toISOString()
    for (const item of examItems(store, id)) {
      const asking = question(item)
      if (asking) store.put('exam_item', { ...item, score: solved(asking, item.chosen) ? 1 : 0, evaluated_at: end })
    }
    store.put('exam', { ...row, finished_at: end })
  }
  return exam(store, id)
}

/** Termine l'examen dont le temps est écoulé, même si l'application était fermée. */
export function finishOverdue(store: Store) {
  for (const row of store.all('exam')) {
    if (!row.finished_at && Date.now() > deadline(row) + GRACE_MS) finishExam(store, row.id)
  }
}

/** Évaluation d'un exercice par la personne. Elle peut se corriger, la date reste celle de la première. */
export function evaluate(store: Store, id: string, number: number, result: ExerciseResult): Exam {
  if (!find(store, id).finished_at) throw new Refusal('Termine l’examen avant d’évaluer tes exercices.')
  const item = findItem(store, id, number)
  if (item.kind === 'QUESTION') throw new Refusal('Une question est corrigée automatiquement.')
  store.put('exam_item', { ...item, score: SCORES[result], evaluated_at: item.evaluated_at ?? now() })
  return exam(store, id)
}

export function deleteExam(store: Store, id: string) {
  find(store, id)
  examItems(store, id).forEach((i) => store.remove('exam_item', `${id}|${i.number}`))
  store.remove('exam', id)
}
