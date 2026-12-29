import { localDay } from '../lib/format'
import type { Course, CourseProgress, Progress, RepeatedMiss, Skill, Standing, StudyTime } from '../lib/types'
import { cardsByCourse, planned, thisDay } from './cards'
import { course, courses, studyTimes } from './content'
import { addDays, daysBetween, monday } from './days'
import { examItems, passed, skill, title } from './exams'
import { SCORES } from './exercises'
import { by, groupBy, time, type Store } from './store'

/** Mêmes règles que `ProgressService` et `Standing` du serveur. */

const WEEKS = 8
const PLANNED_DAYS = 7
const MISSES = 30
/** Réponses prises en compte pour la réussite. */
const RECENT = 20
const LOW = 0.6
const HIGH = 0.85
const SPACED_DAYS = 7
const LONG_AGO_DAYS = 30
const WEAK_FROM = 5
const STRONG_FROM = 10

export interface Evaluation {
  courseId: string
  itemId: string | null
  skill: Skill
  title: string
  score: number
  passedExam: boolean
  at: number
}

function evaluations(store: Store): Evaluation[] {
  const quiz = store.all('quiz_answer').flatMap((a) => {
    const attempt = store.get('quiz_attempt', a.attempt_id)
    if (!attempt || a.correct === null || !a.answered_at) return []
    const itemId = a.question_id && store.get('quiz_question', a.question_id) ? a.question_id : null
    const { level, statement } = a.content
    return { courseId: attempt.course_id, itemId, skill: level, title: statement, score: a.correct ? 1 : 0, passedExam: false, at: time(a.answered_at) }
  })
  const exercises = store.all('exercise_attempt').flatMap((a) => {
    const row = store.get('exercise', a.exercise_id)
    const courseId = store.get('learning_resource', a.exercise_id)?.course_id
    if (!row || !courseId || !a.result || !a.finished_at) return []
    return { courseId, itemId: row.id, skill: 'EXERCISE' as const, title: row.title, score: SCORES[a.result], passedExam: false, at: time(a.finished_at) }
  })
  const exams = store.all('exam').flatMap((exam) => {
    const items = examItems(store, exam.id)
    const passedExam = passed(exam, items)
    return items.flatMap((i) => {
      if (!i.evaluated_at || i.score === null || !i.course_id) return []
      const original = i.kind === 'QUESTION' ? i.question_id && store.get('quiz_question', i.question_id) : i.exercise_id && store.get('exercise', i.exercise_id)
      return { courseId: i.course_id, itemId: original ? original.id : null, skill: skill(i), title: title(i), score: i.score, passedExam, at: time(i.evaluated_at) }
    })
  })
  return [...quiz, ...exercises, ...exams]
}

const points = (list: Evaluation[]) => list.reduce((sum, e) => sum + e.score, 0)
const day = (at: number) => localDay(new Date(at))

/** `studied` : au moins un moment de travail enregistré. `lastReview` : jour de la dernière carte révisée. */
export function standing(list: Evaluation[], studied: boolean, lateCards: number, lastReview: string | null, today: string): Standing {
  const recent = [...list].sort(by((e) => -e.at)).slice(0, RECENT)
  const recentPoints = points(recent)
  const practised = list.some((e) => e.passedExam || (e.skill === 'EXERCISE' && e.score === 1))
  const right = list
    .filter((e) => e.score === 1)
    .map((e) => day(e.at))
    .sort()
  const [first, final] = [right[0], right.at(-1)]
  const spacedDays = first && final ? daysBetween(first, final) : null
  const lastTraining =
    [recent[0] && day(recent[0].at), lastReview]
      .filter((d) => typeof d === 'string')
      .sort()
      .at(-1) ?? null
  const low = recentPoints < LOW * recent.length
  const high = recent.length > 0 && recentPoints >= HIGH * recent.length

  const reasons: Standing['reasons'] = []
  let status: Standing['status']
  if (list.length === 0 && !studied && !lastReview) status = 'NOT_STARTED'
  else if (list.length < RECENT) status = 'IN_PROGRESS'
  else {
    if (low) reasons.push('LOW_SUCCESS')
    if (lateCards > 0) reasons.push('LATE_CARDS')
    if (lastTraining && lastTraining < addDays(today, -LONG_AGO_DAYS)) reasons.push('LONG_AGO')
    if (reasons.length) status = 'TO_REVIEW'
    else status = high && practised && (spacedDays ?? 0) >= SPACED_DAYS ? 'MASTERED' : 'CONSOLIDATING'
  }
  return {
    status,
    reasons,
    answers: list.length,
    recentAnswers: recent.length,
    recentPoints,
    practised,
    spacedDays,
    lateCards,
    lastTraining,
    strong: high && recent.length >= STRONG_FROM,
    weak: low && recent.length >= WEAK_FROM,
  }
}

/** Semaines sans activité comprises, la plus ancienne d'abord. */
export function weeks(list: Evaluation[], times: StudyTime[], today: string): Progress['weeks'] {
  const first = addDays(monday(today), -7 * (WEEKS - 1))
  const byWeek = groupBy(list, (e) => monday(day(e.at)))
  return Array.from({ length: WEEKS }, (_, i) => {
    const start = addDays(first, 7 * i)
    const answers = byWeek.get(start) ?? []
    const seconds = times.filter((t) => monday(t.day) === start).reduce((sum, t) => sum + t.seconds, 0)
    return { start, points: points(answers), answers: answers.length, seconds }
  })
}

/** Ratés au moins deux fois de suite, les plus souvent ratés d'abord. Une réussite, même partielle, remet le compte à zéro. */
export function misses(list: Evaluation[]): RepeatedMiss[] {
  return [
    ...groupBy(
      list.filter((e) => e.itemId),
      (e) => e.itemId,
    ).values(),
  ]
    .flatMap((answers) => {
      const latest = [...answers].sort(by((e) => -e.at))
      const [last] = latest
      const success = latest.findIndex((e) => e.score !== 0)
      const times = success === -1 ? latest.length : success
      if (!last?.itemId || times < 2) return []
      return { courseId: last.courseId, itemId: last.itemId, skill: last.skill, title: last.title, times, lastAt: new Date(last.at).toISOString() }
    })
    .sort(
      by(
        (m) => -m.times,
        (m) => -time(m.lastAt),
      ),
    )
    .slice(0, MISSES)
}

/** `only` : un seul cours, ou tous ceux des matières non archivées. */
export function progress(store: Store, only?: string): Progress {
  const chosen: Course[] = only ? [course(store, only)] : courses(store)
  const ids = new Set(chosen.map((c) => c.id))
  const today = thisDay()
  const all = evaluations(store).filter((e) => ids.has(e.courseId))
  const byCourse = groupBy(all, (e) => e.courseId)
  const times = studyTimes(store, '').filter((t) => ids.has(t.courseId))
  const cards = cardsByCourse(store, today)
  return {
    courses: chosen.map(({ id, title: name, subjectId }): CourseProgress => {
      const list = byCourse.get(id) ?? []
      const seconds = times.filter((t) => t.courseId === id).reduce((sum, t) => sum + t.seconds, 0)
      const deck = cards.get(id) ?? null
      const skills = Object.fromEntries([...groupBy(list, (e) => e.skill)].map(([s, e]) => [s, { points: points(e), answers: e.length }]))
      return { courseId: id, title: name, subjectId, standing: standing(list, seconds > 0, deck?.late ?? 0, deck?.lastReview ?? null, today), skills, seconds, cards: deck }
    }),
    weeks: weeks(all, times, today),
    misses: misses(all),
    planned: planned(store, today, PLANNED_DAYS).filter((d) => ids.has(d.courseId)),
  }
}
