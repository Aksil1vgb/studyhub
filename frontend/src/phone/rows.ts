import type { ExerciseDifficulty, ExerciseResult, QuizChoice, QuizLevel, StudyOrigin, StudySource, SummarySection, VisualConfig } from '../lib/types'

/** Lignes des tables de StudyHub, telles que la sauvegarde les écrit. Seules les colonnes utiles ici sont décrites. */
export interface Rows {
  subject: { id: string; name: string; description: string; color: string; icon: string; position: number; archived_at: string | null }
  chapter: { id: string; subject_id: string; title: string; position: number }
  course: { id: string; subject_id: string; chapter_id: string | null; title: string; description: string; position: number }
  course_note: {
    id: string
    course_id: string
    title: string
    content: string
    version: number
    created_at: string
    updated_at: string
    /** Version de l'ordinateur au premier changement fait ici. Nulle pour une note écrite sur le téléphone, absente si rien n'a changé. */
    base?: number | null
    /** Supprimée ici. La ligne reste, pour comparer sa version à la prochaine copie. */
    deleted?: boolean
  }
  document: { id: string; course_id: string; title: string; role: 'COURS' | 'TD' | 'TP' | 'CORRECTION' | 'ANNALE' | 'ANNEXE'; created_at: string }
  document_version: {
    id: string
    document_id: string
    number: number
    original_name: string
    format: 'PDF' | 'DOCX' | 'PPTX' | 'TXT' | 'MARKDOWN'
    size_bytes: number
    page_count: number | null
  }
  document_reading: { document_id: string; last_page: number; opened_at: string }
  /** `phone` : temps passé sur ce téléphone, qui s'ajoute à celui de l'ordinateur. */
  study_time: { course_id: string; day: string; seconds: number; phone?: boolean }
  /** Ce que l'ordinateur a déjà ajouté à `study_time` depuis ce téléphone. */
  phone_study_time: { device_id: string; course_id: string; day: string; seconds: number }
  learning_resource: { id: string; course_id: string; origin: StudyOrigin; edited: boolean; created_at: string }
  resource_source: { resource_id: string } & SourceColumns
  summary_point: { id: string; section: SummarySection; position: number; content: string }
  flashcard: {
    id: string
    question: string
    answer: string
    explanation: string
    status: 'PROPOSED' | 'KEPT' | 'REJECTED'
  }
  /** L'ordre vient de `reviewed_at` et non de `number`, pour réunir les révisions des deux appareils. */
  flashcard_review: { flashcard_id: string; rating: number; day: string; reviewed_at: string }
  quiz_question: { id: string; level: QuizLevel; statement: string; choices: QuizChoice[]; discarded: boolean }
  quiz_attempt: { id: string; course_id: string; immediate: boolean; started_at: string; finished_at: string | null }
  quiz_answer: {
    attempt_id: string
    number: number
    question_id: string | null
    content: AskedQuestion
    chosen: number[] | null
    correct: boolean | null
    answered_at: string | null
  }
  exercise: {
    id: string
    title: string
    statement: string
    difficulty: ExerciseDifficulty | null
    notions: string[]
    hint: string
    method: string
    solution: string
    mistakes: string
    guide_origin: StudyOrigin | null
    discarded: boolean
  }
  exercise_correction: { exercise_id: string } & SourceColumns
  exercise_attempt: {
    id: string
    exercise_id: string
    answer: string
    hint_seen: boolean
    review: { right: string[]; wrong: string[]; advice: string } | null
    started_at: string
    revealed_at: string | null
    result: ExerciseResult | null
    finished_at: string | null
    /** Réponse avant le premier changement fait ici, pour que l'ordinateur voie s'il l'a changée aussi. */
    base?: string
  }
  visual: { id: string; title: string; note: string; config: VisualConfig; discarded: boolean }
  exam: { id: string; title: string; minutes: number; started_at: string; finished_at: string | null }
  exam_item: {
    exam_id: string
    number: number
    kind: 'QUESTION' | 'EXERCISE'
    course_id: string | null
    question_id: string | null
    exercise_id: string | null
    course: string
    content: AskedQuestion | GivenExercise
    chosen: number[] | null
    answer: string
    score: number | null
    evaluated_at: string | null
  }
}

interface SourceColumns {
  document_id: string | null
  title: string
  section: string
  page_start: number
  page_end: number
  excerpt: string
}

/** Question copiée au moment où elle est posée. */
export interface AskedQuestion {
  level: QuizLevel
  statement: string
  choices: QuizChoice[]
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
}

/** Exercice copié au moment où il est donné dans un examen. */
export interface GivenExercise {
  exerciseId: string
  title: string
  statement: string
  difficulty: ExerciseDifficulty | null
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
  solution: { method: string; solution: string; mistakes: string; origin: StudyOrigin | null; teacher: StudySource | null }
}

export type TableName = keyof Rows

/** Ce qui distingue une ligne des autres de sa table. */
export const keyOf: { [T in TableName]: (row: Rows[T]) => string } = {
  subject: (r) => r.id,
  chapter: (r) => r.id,
  course: (r) => r.id,
  course_note: (r) => r.id,
  document: (r) => r.id,
  document_version: (r) => r.id,
  document_reading: (r) => r.document_id,
  study_time: (r) => `${r.course_id}|${r.day}${r.phone ? '|phone' : ''}`,
  phone_study_time: (r) => `${r.course_id}|${r.day}`,
  learning_resource: (r) => r.id,
  resource_source: (r) => r.resource_id,
  summary_point: (r) => r.id,
  flashcard: (r) => r.id,
  flashcard_review: (r) => `${r.flashcard_id}|${Date.parse(r.reviewed_at)}`,
  quiz_question: (r) => r.id,
  quiz_attempt: (r) => r.id,
  quiz_answer: (r) => `${r.attempt_id}|${r.number}`,
  exercise: (r) => r.id,
  exercise_correction: (r) => r.exercise_id,
  exercise_attempt: (r) => r.id,
  visual: (r) => r.id,
  exam: (r) => r.id,
  exam_item: (r) => `${r.exam_id}|${r.number}`,
}

export const tableNames = Object.keys(keyOf) as TableName[]
