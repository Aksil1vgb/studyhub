import type { ExerciseResult, Rating } from '../lib/types'
import { bridge, type Change, type Progression } from './bridge'
import * as cards from './cards'
import * as content from './content'
import * as exams from './exams'
import * as exercises from './exercises'
import { progress } from './progress'
import * as quiz from './quiz'
import { tableNames, type Rows, type TableName } from './rows'
import { stillHere, type PhoneNote } from './received'
import { Refusal, Store } from './store'

/**
 * Répond aux demandes de l'interface à la place du serveur, qui n'existe pas sur le téléphone.
 * Mêmes adresses et mêmes réponses que l'API, pour que les pages soient les mêmes des deux côtés.
 */

/** Fichiers servis par l'application Android, voir `android/src`. */
const dataUrl = (name: string) => `/donnees/${name}`
export const phoneFileUrl = (documentId: string) => `/fichiers/${documentId}`

interface Loaded {
  store: Store
  /** Date de la sauvegarde copiée de l'ordinateur. */
  copiedAt: string
}

async function lines<T>(table: string): Promise<T[]> {
  const response = await fetch(dataUrl(`${table}.jsonl`))
  // Une table vide ou inconnue de cette sauvegarde n'a pas de fichier.
  if (!response.ok) return []
  return (await response.text())
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T)
}

/** Nul tant qu'aucune sauvegarde n'est choisie. */
async function load(): Promise<Loaded | null> {
  const manifest = await fetch(dataUrl('studyhub.json'))
  if (!manifest.ok) return null
  const { createdAt } = (await manifest.json()) as { createdAt: string }
  const tables = await Promise.all(tableNames.map(async (name) => [name, await lines(name)] as const))
  const copied = Object.fromEntries(tables) as { [T in TableName]: Rows[T][] }
  // Sans eux, continuer afficherait des cours sans le travail fait ici.
  const text = bridge().changes()
  if (text === null) throw new Error('Changements illisibles')
  const progression = JSON.parse(text) as Progression
  const mine = <T extends { device_id: string }>(rows: T[]) => rows.filter((r) => r.device_id === progression.device)
  copied.phone_study_time = mine(copied.phone_study_time)
  const received = mine(await lines<{ device_id: string; last_change: number }>('phone_import'))[0]?.last_change ?? 0
  const changes = stillHere(progression.changes, received, mine(await lines<PhoneNote>('phone_note')))
  const journal = {
    save: (list: Change[]) => {
      if (!bridge().save(JSON.stringify(list))) throw new Error('Changements non enregistrés')
    },
    forget: (table: string, key: string) => bridge().forget(table, key),
  }
  return { store: new Store(copied, changes, journal), copiedAt: createdAt }
}

let loaded: Promise<Loaded | null> | null = null

async function data(): Promise<Loaded | null> {
  loaded ??= load()
  try {
    return await loaded
  } catch (error) {
    // Un nouvel essai doit relire les fichiers.
    loaded = null
    throw error
  }
}

/** Oublie ce qui est en mémoire. Pour les tests. */
export const reset = () => (loaded = null)

interface Asked {
  id: string
  number: number
  query: URLSearchParams
  body: unknown
}

type Route = [method: string, path: RegExp, answer: (store: Store, asked: Asked) => unknown]

const ID = '([0-9a-f-]{36})'
const route = (method: string, path: string, answer: Route[2]): Route => [
  method,
  new RegExp(`^${path.replace(':id', ID).replace(':number', '(\\d+)')}$`),
  answer,
]

const routes: Route[] = [
  route('GET', '/subjects', (s, { query }) => content.subjects(s, query.get('archived') === 'true')),
  route('GET', '/subjects/:id/outline', (s, { id }) => content.outline(s, id)),
  route('GET', '/courses', (s) => content.courses(s)),
  route('GET', '/courses/:id', (s, { id }) => content.course(s, id)),
  route('GET', '/courses/:id/documents', (s, { id }) => content.documents(s, id)),
  route('GET', '/documents/counts', (s) => content.documentCounts(s)),
  route('GET', '/documents/recent', (s) => content.recentDocuments(s)),
  route('GET', '/documents/:id', (s, { id }) => content.document(s, id)),
  route('PUT', '/documents/:id/reading', (s, { id, body }) => content.recordReading(s, id, (body as { page: number }).page)),
  route('GET', '/courses/:id/notes', (s, { id }) => content.notes(s, id)),
  route('POST', '/courses/:id/notes', (s, { id }) => content.createNote(s, id)),
  route('GET', '/notes/recent', (s) => content.recentNotes(s)),
  route('PUT', '/notes/:id', (s, { id, body }) => content.updateNote(s, id, body as Parameters<typeof content.updateNote>[2])),
  route('DELETE', '/notes/:id', (s, { id }) => content.deleteNote(s, id)),
  route('GET', '/activity', (s, { query }) => content.studyTimes(s, query.get('since') ?? '')),
  route('POST', '/activity', (s, { body }) => {
    const { courseId, day, seconds } = body as { courseId: string; day: string; seconds: number }
    content.addStudyTime(s, courseId, day, seconds)
  }),
  route('GET', '/courses/:id/summary', (s, { id }) => ({ points: content.summary(s, id), writing: null })),
  route('GET', '/courses/:id/visuals', (s, { id }) => ({ visuals: content.visuals(s, id), writing: null })),
  route('GET', '/visuals/:id', (s, { id }) => content.visual(s, id)),
  // Les lectures automatiques se font et se relisent sur l'ordinateur.
  route('GET', '/analyses', () => []),

  route('GET', '/courses/:id/flashcards', (s, { id }) => ({ cards: cards.flashcards(s, id), writing: null })),
  route('GET', '/reviews', (s, { query }) => cards.today(s, query.get('courseId'), query.get('day') ?? cards.thisDay(), Number(query.get('extra')))),
  route('POST', '/flashcards/:id/reviews', (s, { id, body }) => cards.review(s, id, body as { number: number; day: string; rating: Rating })),

  route('GET', '/courses/:id/quiz', (s, { id }) => quiz.overview(s, id)),
  route('POST', '/courses/:id/quiz/attempts', (s, { id, body }) => quiz.start(s, id, body as quiz.Start)),
  route('GET', '/quiz/attempts/:id', (s, { id }) => quiz.attempt(s, id)),
  route('PUT', '/quiz/attempts/:id/answers/:number', (s, { id, number, body }) => quiz.answer(s, id, number, (body as { chosen: number[] }).chosen)),
  route('POST', '/quiz/attempts/:id/finish', (s, { id }) => quiz.finish(s, id)),
  route('DELETE', '/quiz/attempts/:id', (s, { id }) => quiz.abandon(s, id)),

  route('GET', '/courses/:id/exercises', (s, { id }) => ({ exercises: exercises.exercises(s, id), writing: null })),
  route('GET', '/exercises/:id', (s, { id }) => exercises.exercise(s, id)),
  route('PUT', '/exercises/:id/answer', (s, { id, body }) => exercises.writeAnswer(s, id, (body as { answer: string }).answer)),
  route('POST', '/exercises/:id/hint', (s, { id }) => exercises.hint(s, id)),
  route('POST', '/exercises/:id/correction', (s, { id }) => exercises.reveal(s, id)),
  route('POST', '/exercises/:id/result', (s, { id, body }) => exercises.finish(s, id, (body as { result: ExerciseResult }).result)),
  route('POST', '/exercises/:id/attempts', (s, { id }) => exercises.restart(s, id)),

  route('GET', '/exams', (s) => exams.exams(s)),
  route('GET', '/exams/pool', (s) => exams.pool(s)),
  route('POST', '/exams', (s, { body }) => exams.startExam(s, body as exams.ExamRequest)),
  route('GET', '/exams/:id', (s, { id }) => exams.exam(s, id)),
  route('PUT', '/exams/:id/answers/:number', (s, { id, number, body }) => exams.answerExam(s, id, number, body as { chosen?: number[]; answer?: string })),
  route('POST', '/exams/:id/finish', (s, { id }) => exams.finishExam(s, id)),
  route('PUT', '/exams/:id/results/:number', (s, { id, number, body }) => exams.evaluate(s, id, number, (body as { result: ExerciseResult }).result)),
  route('DELETE', '/exams/:id', (s, { id }) => exams.deleteExam(s, id)),

  route('GET', '/progress', (s) => progress(s)),
  route('GET', '/courses/:id/progress', (s, { id }) => progress(s, id)),
]

export async function respond(method: string, path: string, body?: unknown): Promise<Response> {
  try {
    const found = await data()
    const url = new URL(path, 'https://telephone')
    if (url.pathname === '/auth/status') return json({ initialized: found !== null, username: found && 'téléphone' })
    if (!found) throw new Refusal('Choisis d’abord une sauvegarde de StudyHub.')
    if (url.pathname === '/backup') return json({ lastBackupAt: found.copiedAt, safetyCopy: null })
    const text = /^\/documents\/([0-9a-f-]{36})\/text$/.exec(url.pathname)?.[1]
    if (text) return await documentText(found.store, text)
    for (const [verb, pattern, answer] of routes) {
      const match = verb === method && pattern.exec(url.pathname)
      if (!match) continue
      const asked = { id: match[1] ?? '', number: Number(match[2]), query: url.searchParams, body }
      return json(
        found.store.together(() => {
          // Une dernière réponse doit pouvoir passer juste après la fin, avant que l'examen ne soit corrigé.
          exams.finishOverdue(found.store)
          return answer(found.store, asked)
        }),
      )
    }
    throw new Refusal('Cette action se fait sur l’ordinateur.')
  } catch (error) {
    if (error instanceof Refusal) return json({ detail: error.message }, error.status)
    console.error(error)
    return json({ detail: 'Le téléphone n’a pas pu lire ou enregistrer tes données. Vérifie qu’il reste de la place, puis réessaie.' }, 500)
  }
}

function json(value: unknown, status = 200): Response {
  if (value === undefined) return new Response(null, { status: 204 })
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Texte d'un fichier TXT ou Markdown. Pour un DOCX ou un PPTX, dont la version PDF reste sur l'ordinateur, texte lu par StudyHub. */
async function documentText(store: Store, id: string): Promise<Response> {
  const version = content.currentVersion(store, id)
  if (version.format === 'TXT' || version.format === 'MARKDOWN') {
    const file = await fetch(phoneFileUrl(id))
    if (!file.ok) throw new Refusal('Ce fichier n’est pas dans la copie du téléphone. Mets à jour tes cours depuis les réglages.', 404)
    return new Response(decode(await file.arrayBuffer()))
  }
  const pages = (await lines<{ version_id: string; number: number; content: string }>('document_page')).filter((p) => p.version_id === version.id)
  if (!pages.some((p) => p.content.trim())) throw new Refusal('Ce document n’a pas encore été lu par StudyHub sur l’ordinateur. Tu peux l’ouvrir là-bas.', 404)
  return new Response(
    pages
      .sort((a, b) => a.number - b.number)
      .map((p) => `Page ${p.number}\n\n${p.content.trim()}`)
      .join('\n\n\n'),
  )
}

/** Un ancien fichier texte de Windows n'est pas en UTF-8. */
function decode(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}
