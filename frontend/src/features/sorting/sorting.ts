import { api, errorMessage } from '../../lib/api'
import { searchable } from '../../lib/format'
import type { BackgroundJob, Chapter, Course, CourseDocument, DocumentRole, Outline, Subject } from '../../lib/types'
import { guessRole, uploadDocument } from '../documents/documents'
import { COLORS } from '../subjects/appearance'

/** Début d'un fichier, lu sans l'enregistrer. */
export interface Opening {
  text: string
  /** Cours qui contiennent déjà ce fichier. */
  alreadyIn: string[]
}

export interface Place {
  subject: string
  chapter: string
  course: string
}

/** Dans l'ordre des fichiers envoyés. Nul pour celui que le modèle n'a pas su ranger. Un cours peut être vide. */
export interface Sorting {
  job: BackgroundJob | null
  proposals: ((Place & { role: DocumentRole }) | null)[]
}

/** Cours où vont des fichiers, à créer ou non. */
export interface Destination extends Place {
  id: number
}

export interface SortedFile {
  file: File
  role: DocumentRole
  destination: number
  alreadyIn: string[]
  sending?: boolean
  error?: string
  imported?: CourseDocument
}

export const openFile = (file: File) => {
  const form = new FormData()
  form.append('file', file)
  return api<Opening>('POST', '/sorting/files', form)
}
/** Matière vide : l'IA cherche aussi la matière. */
export const askSorting = (subject: string, files: { name: string; text: string }[]) => api('POST', '/sorting', { subject, files })
export const readSorting = () => api<Sorting>('GET', '/sorting')
export const stopSorting = () => api('DELETE', '/sorting')

/** Le même nom à une majuscule, un accent ou un signe près, comme sur le serveur. */
const same = (a: string, b: string) => key(a) === key(b)
const key = (text: string) => searchable(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export const findSubject = (subjects: Subject[], name: string) => subjects.find((s) => same(s.name, name))
export const findChapter = (chapters: Chapter[], title: string) => chapters.find((c) => same(c.title, title))
/** Dans la matière entière : un cours déjà rangé reste dans son chapitre. */
export const findCourse = (courses: Course[], title: string) => courses.find((c) => same(c.title, title))

/** Les leçons d'abord : un TD trouve alors le cours dont il parle. */
export const lessonsFirst = <T extends { file: File }>(files: T[]) =>
  files.toSorted((a, b) => Number(guessRole(a.file.name) !== 'COURS') - Number(guessRole(b.file.name) !== 'COURS'))

const titleOf = (name: string) => name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim().slice(0, 200) || name

/** Réunit les fichiers du même cours, sauf si le cours est à compléter. Sans proposition, le nom du fichier sert de titre. */
export function arrange(files: { file: File; alreadyIn: string[] }[], proposals: Sorting['proposals'], subject = ''): { destinations: Destination[]; files: SortedFile[] } {
  const destinations: Destination[] = []
  const sorted = files.map(({ file, alreadyIn }, i) => {
    const { role, ...place } = proposals[i] ?? { subject, chapter: '', course: titleOf(file.name), role: guessRole(file.name) }
    let destination = destinations.find((d) => place.course && same(d.subject, place.subject) && same(d.course, place.course))
    if (!destination) {
      destination = { id: destinations.length, ...place }
      destinations.push(destination)
    }
    return { file, alreadyIn, destination: destination.id, role }
  })
  return { destinations, files: sorted }
}

const freeColor = (subjects: Subject[]) => {
  const colors = Object.keys(COLORS)
  return colors.find((color) => subjects.every((s) => s.color !== color)) ?? colors[subjects.length % colors.length] ?? 'bleu'
}

/** Crée ce qui manque, puis importe. Tout est cherché avant d'être créé : recommencer après un échec ne crée pas de double. */
export async function save(destinations: Destination[], files: SortedFile[], change: (file: File, patch: Partial<SortedFile>) => void) {
  let subjects: Subject[] | undefined
  const outlines = new Map<string, Outline>()

  async function courseOf({ subject, chapter, course }: Place): Promise<string> {
    subjects ??= await api<Subject[]>('GET', '/subjects?archived=false')
    let owner = findSubject(subjects, subject)
    if (!owner) {
      owner = await api<Subject>('POST', '/subjects', { name: subject.trim(), description: '', color: freeColor(subjects), icon: 'book-open' })
      subjects.push(owner)
    }
    const outline = outlines.get(owner.id) ?? (await api<Outline>('GET', `/subjects/${owner.id}/outline`))
    outlines.set(owner.id, outline)
    const existing = findCourse(outline.courses, course)
    if (existing) return existing.id
    let parent = chapter.trim() ? findChapter(outline.chapters, chapter) : undefined
    if (!parent && chapter.trim()) {
      parent = await api<Chapter>('POST', `/subjects/${owner.id}/chapters`, { title: chapter.trim() })
      outline.chapters.push(parent)
    }
    const created = await api<Course>('POST', `/subjects/${owner.id}/courses`, { title: course.trim(), description: '', chapterId: parent?.id ?? null })
    outline.courses.push(created)
    return created.id
  }

  // Un fichier à la fois : un échec n'empêche pas les suivants.
  for (const { file, role, destination, imported } of files) {
    const place = destinations.find((d) => d.id === destination)
    if (imported || !place) continue
    change(file, { sending: true, error: undefined })
    try {
      change(file, { sending: false, imported: await uploadDocument(await courseOf(place), file, role) })
    } catch (error) {
      change(file, { sending: false, error: errorMessage(error) })
    }
  }
}
