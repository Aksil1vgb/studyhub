import type { Chapter, Course, CourseDocument, Note, Outline, StudyTime, Subject, SummaryPoint, Visual } from '../lib/types'
import type { Rows } from './rows'
import { by, groupBy, now, Refusal, time, type Store } from './store'

/** Lecture des matières, cours, documents, synthèses et visuels. Notes, position de lecture et temps d'étude s'écrivent aussi ici. */

const subjectView = (store: Store, s: Rows['subject']): Subject => ({
  id: s.id,
  name: s.name,
  description: s.description,
  color: s.color,
  icon: s.icon,
  archived: s.archived_at !== null,
  courseCount: store.all('course').filter((c) => c.subject_id === s.id).length,
})

const chapterView = (c: Rows['chapter']): Chapter => ({ id: c.id, subjectId: c.subject_id, title: c.title })

const courseView = (c: Rows['course']): Course => ({
  id: c.id,
  subjectId: c.subject_id,
  chapterId: c.chapter_id,
  title: c.title,
  description: c.description,
})

export function subjects(store: Store, archived: boolean): Subject[] {
  return store
    .all('subject')
    .filter((s) => (s.archived_at !== null) === archived)
    .sort(archived ? by((s) => -time(s.archived_at ?? '')) : by((s) => s.position))
    .map((s) => subjectView(store, s))
}

export function outline(store: Store, subjectId: string): Outline {
  const subject = store.get('subject', subjectId)
  if (!subject) throw new Refusal('Cette matière n’existe pas ou a été supprimée.', 404)
  const inside = <T extends { subject_id: string; position: number }>(rows: T[]) =>
    rows.filter((r) => r.subject_id === subjectId).sort(by((r) => r.position))
  return {
    subject: subjectView(store, subject),
    chapters: inside(store.all('chapter')).map(chapterView),
    courses: inside(store.all('course')).map(courseView),
  }
}

/** Cours des matières non archivées, par titre. */
export function courses(store: Store): Course[] {
  return store
    .all('course')
    .filter((c) => store.get('subject', c.subject_id)?.archived_at === null)
    .sort((a, b) => a.title.localeCompare(b.title, 'fr'))
    .map(courseView)
}

export function course(store: Store, id: string): Course {
  const row = store.get('course', id)
  if (!row) throw new Refusal('Ce cours n’existe pas ou a été supprimé.', 404)
  return courseView(row)
}

// --- Documents

/** Fichier le plus récent d'un document. */
export function currentVersion(store: Store, documentId: string): Rows['document_version'] {
  const version = store
    .all('document_version')
    .filter((v) => v.document_id === documentId)
    .sort(by((v) => -v.number))[0]
  if (!version) throw new Refusal('Ce document n’existe pas ou a été supprimé.', 404)
  return version
}

function documentView(store: Store, d: Rows['document']): CourseDocument {
  const version = currentVersion(store, d.id)
  const reading = store.get('document_reading', d.id)
  return {
    id: d.id,
    courseId: d.course_id,
    title: d.title,
    role: d.role,
    originalName: version.original_name,
    format: version.format,
    sizeBytes: version.size_bytes,
    pageCount: version.page_count,
    createdAt: d.created_at,
    lastPage: reading?.last_page ?? null,
    openedAt: reading?.opened_at ?? null,
  }
}

export function documents(store: Store, courseId: string): CourseDocument[] {
  course(store, courseId)
  return store
    .all('document')
    .filter((d) => d.course_id === courseId)
    .sort(by((d) => time(d.created_at)))
    .map((d) => documentView(store, d))
}

export function document(store: Store, id: string): CourseDocument {
  const row = store.get('document', id)
  if (!row) throw new Refusal('Ce document n’existe pas ou a été supprimé.', 404)
  return documentView(store, row)
}

const RECENT = 5

export function recentDocuments(store: Store): CourseDocument[] {
  return store
    .all('document_reading')
    .sort(by((r) => -time(r.opened_at)))
    .flatMap((r) => store.get('document', r.document_id) ?? [])
    .slice(0, RECENT)
    .map((d) => documentView(store, d))
}

export function documentCounts(store: Store): Record<string, number> {
  return Object.fromEntries([...groupBy(store.all('document'), (d) => d.course_id)].map(([id, list]) => [id, list.length]))
}

export function recordReading(store: Store, id: string, page: number) {
  document(store, id)
  store.put('document_reading', { document_id: id, last_page: page, opened_at: now() })
}

// --- Synthèse et visuels

/** Cours, origine et passage d'un contenu pour réviser. Nul s'il n'est pas dans la copie. */
export function resource(store: Store, id: string) {
  const row = store.get('learning_resource', id)
  if (!row) return null
  return { courseId: row.course_id, origin: row.origin, edited: row.edited, source: source(store, store.get('resource_source', id)) }
}

export function source(store: Store, row: Rows['resource_source'] | Rows['exercise_correction'] | undefined) {
  if (!row) return null
  return {
    documentId: row.document_id && store.get('document', row.document_id) ? row.document_id : null,
    title: row.title,
    section: row.section,
    pageStart: row.page_start,
    pageEnd: row.page_end,
    excerpt: row.excerpt,
  }
}

/** Contenus d'une table dans un cours, du plus ancien au plus récent. */
export function inCourse<T extends 'summary_point' | 'flashcard' | 'quiz_question' | 'exercise' | 'visual'>(
  store: Store,
  table: T,
  courseId: string,
): Rows[T][] {
  course(store, courseId)
  const created = (id: string) => time(store.get('learning_resource', id)?.created_at ?? '')
  return store
    .all(table)
    .filter((r) => store.get('learning_resource', r.id)?.course_id === courseId)
    .sort(
      by(
        (r) => created(r.id),
        (r) => r.id,
      ),
    )
}

export function summary(store: Store, courseId: string): SummaryPoint[] {
  return inCourse(store, 'summary_point', courseId)
    .sort(
      by(
        (p) => p.position,
        (p) => p.id,
      ),
    )
    .flatMap(({ id, section, content }) => {
      const from = resource(store, id)
      return from ? [{ id, section, content, origin: from.origin, edited: from.edited, source: from.source }] : []
    })
}

function visualView(store: Store, { id, title, note, config, discarded }: Rows['visual']): Visual | null {
  const from = resource(store, id)
  return from && { id, title, note, config, discarded, ...from }
}

export const visuals = (store: Store, courseId: string): Visual[] =>
  inCourse(store, 'visual', courseId).flatMap((v) => visualView(store, v) ?? [])

export function visual(store: Store, id: string): Visual {
  const row = store.get('visual', id)
  const view = row && visualView(store, row)
  if (!view) throw new Refusal('Ce visuel n’existe pas ou a été supprimé.', 404)
  return view
}

// --- Notes

const noteView = (n: Rows['course_note']): Note => ({
  id: n.id,
  courseId: n.course_id,
  title: n.title,
  content: n.content,
  version: n.version,
  updatedAt: n.updated_at,
})

const kept = (store: Store) => store.all('course_note').filter((n) => !n.deleted && store.get('course', n.course_id))

export function notes(store: Store, courseId: string): Note[] {
  course(store, courseId)
  return kept(store)
    .filter((n) => n.course_id === courseId)
    .sort(by((n) => time(n.created_at)))
    .map(noteView)
}

export const recentNotes = (store: Store): Note[] =>
  kept(store)
    .sort(by((n) => -time(n.updated_at)))
    .slice(0, RECENT)
    .map(noteView)

export function createNote(store: Store, courseId: string): Note {
  course(store, courseId)
  const at = now()
  const note = { id: crypto.randomUUID(), course_id: courseId, title: '', content: '', version: 0, created_at: at, updated_at: at, base: null }
  store.put('course_note', note)
  return noteView(note)
}

function findNote(store: Store, id: string) {
  const note = store.get('course_note', id)
  if (!note || note.deleted) throw new Refusal('Cette note n’existe pas ou a été supprimée.', 404)
  return note
}

/** Version de l'ordinateur sur laquelle s'appuie le changement. */
const base = (note: Rows['course_note']) => (note.base === undefined ? note.version : note.base)

export function updateNote(store: Store, id: string, input: { title: string; content: string; version: number }): Note {
  const note = findNote(store, id)
  if (note.version !== input.version) throw new Refusal('Ce contenu a été modifié ailleurs. Recharge la page avant de continuer.')
  if (input.title.length > 200) throw new Refusal('Le titre a 200 caractères au maximum.')
  if (input.content.length > 200_000) throw new Refusal('Cette note est trop longue. Répartis-la en plusieurs notes.')
  const changed = { ...note, title: input.title.trim(), content: input.content, version: note.version + 1, updated_at: now(), base: base(note) }
  store.put('course_note', changed)
  return noteView(changed)
}

export function deleteNote(store: Store, id: string) {
  const note = findNote(store, id)
  // Une note écrite ici n'existe nulle part ailleurs.
  if (note.base === null) store.remove('course_note', id)
  else store.put('course_note', { ...note, content: '', deleted: true, base: base(note) })
}

// --- Temps d'étude

export function addStudyTime(store: Store, courseId: string, day: string, seconds: number) {
  course(store, courseId)
  const old = store.get('study_time', `${courseId}|${day}|phone`)?.seconds ?? 0
  store.put('study_time', { course_id: courseId, day, seconds: old + seconds, phone: true })
}

/** Temps des deux appareils réunis, à partir de `since` compris. */
export function studyTimes(store: Store, since: string): StudyTime[] {
  const rows = store
    .all('study_time')
    .filter((t) => t.day >= since && store.get('course', t.course_id))
    // Déjà compté dans le temps de l'ordinateur.
    .map((t) => (t.phone ? { ...t, seconds: Math.max(0, t.seconds - (store.get('phone_study_time', `${t.course_id}|${t.day}`)?.seconds ?? 0)) } : t))
  return [...groupBy(rows, (t) => `${t.day}|${t.course_id}`)]
    .sort(by(([key]) => key))
    .flatMap(([, [first, ...rest]]) =>
      first ? [{ courseId: first.course_id, day: first.day, seconds: Math.min(86_400, rest.reduce((sum, t) => sum + t.seconds, first.seconds)) }] : [],
    )
}
