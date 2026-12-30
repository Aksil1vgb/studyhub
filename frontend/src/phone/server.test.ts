import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Exam, Flashcard, Note, Progress, QuizAttempt, TodayReviews } from '../lib/types'
import type { Change, SavedChange } from './bridge'
import { reset, respond } from './server'
import type { Rows, TableName } from './rows'

/** Sauvegarde d'un vrai serveur et ses réponses, voir `e2e/telephone/reference.mjs`. */
const files = import.meta.glob<string>('./fixtures/*', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const file = (name: string) => files[`./fixtures/${name}`]
const answers = JSON.parse(file('reponses.json') ?? '') as Record<string, { at: string; body: unknown }>

function known<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Absent des données d’essai.')
  return value
}

const DEVICE = '11111111-1111-4111-8111-111111111111'
let saved: Map<string, SavedChange>
let last: number
/** Lignes d'une copie plus récente, à la place de celles du fichier. */
let newer: Record<string, object[]>

beforeEach(() => {
  saved = new Map()
  last = 0
  newer = {}
  vi.stubEnv('TZ', 'Europe/Paris')
  vi.useFakeTimers({
    now: new Date(known(answers['/progress?zone=Europe/Paris']).at),
    toFake: ['Date'],
  })
  vi.stubGlobal('fetch', (url: string) => {
    const name = url.split('/').at(-1) ?? ''
    const text = newer[name]?.map((row) => JSON.stringify(row)).join('\n') ?? file(name)
    return Promise.resolve(text === undefined ? new Response(null, { status: 404 }) : new Response(text))
  })
  window.StudyHubAndroid = {
    changes: () => JSON.stringify({ format: 1, device: DEVICE, last, changes: [...saved.values()].sort((a, b) => a.number - b.number) }),
    save: (changes) => {
      for (const c of JSON.parse(changes) as Change[]) saved.set(`${c.table} ${c.key}`, { ...c, number: ++last })
      return true
    },
    forget: (table, key) => saved.delete(`${table} ${key}`),
    choose: () => undefined,
    export: () => undefined,
    computer: () => '{}',
    pair: () => false,
    cancelPairing: () => undefined,
    sync: () => undefined,
    unpair: () => undefined,
  }
  reset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  delete window.StudyHubAndroid
})

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await respond(method, path, body)
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path} : ${response.status} ${text}`)
  return (text ? JSON.parse(text) : undefined) as T
}

/** Le serveur donne ses dates au millionième de seconde, un navigateur au millième. */
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable)
  if (typeof value === 'number') return Math.round(value * 1e9) / 1e9
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+(Z|\+00:00)$/.test(value)) return new Date(value).toISOString()
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, comparable(v)]))
  return value
}

describe('Le téléphone répond comme le serveur', () => {
  it.each(Object.keys(answers))('%s', async (path) => {
    const { at, body } = known(answers[path])
    vi.setSystemTime(new Date(at))
    // `cards.courseId` répète le cours qui le contient, l'interface ne le lit pas.
    const expected = path.includes('progress')
      ? {
          ...(body as Progress),
          courses: (body as Progress).courses.map((c) => ({
            ...c,
            cards: c.cards && { ...c.cards, courseId: undefined },
          })),
        }
      : body
    expect(comparable(await call('GET', path))).toEqual(comparable(expected))
  })
})

describe('Le travail fait sur le téléphone', () => {
  const rows = <T extends TableName>(table: T) =>
    (file(`${table}.jsonl`) ?? '')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Rows[T])
  const course = known(rows('course').find((c) => c.title === 'Ordonnancement')).id
  const other = known(rows('course').find((c) => c.title === 'Écriture')).id
  const today = '2026-12-29'
  const reviews = () => call<TodayReviews>('GET', `/reviews?day=${today}&extra=10`)
  const start = (immediate: boolean, more = {}) =>
    call<QuizAttempt>('POST', `/courses/${course}/quiz/attempts`, {
      levels: ['KNOWLEDGE', 'REASONING'],
      count: 4,
      immediate,
      mistakes: false,
      ...more,
    })

  it('garde une carte révisée après un redémarrage', async () => {
    vi.setSystemTime(new Date('2026-12-30T09:00:00Z'))
    const day = '2026-12-30'
    const { questions } = await call<TodayReviews>('GET', `/reviews?day=${day}&extra=0`)
    const { card } = known(questions[0])
    await call('POST', `/flashcards/${card.id}/reviews`, {
      number: card.reviews + 1,
      day,
      rating: 'EASY',
    })
    reset()
    const { cards } = await call<{ cards: Flashcard[] }>('GET', `/courses/${card.courseId}/flashcards`)
    const after = known(cards.find((c) => c.id === card.id))
    expect(after.reviews).toBe(card.reviews + 1)
    expect(known(after.dueOn) > day).toBe(true)
    expect((await call<TodayReviews>('GET', `/reviews?day=${day}&extra=0`)).questions.map((q) => q.card.id)).not.toContain(card.id)
  })

  it('cache les réponses d’un QCM jusqu’à la correction', async () => {
    const attempt = await start(false)
    expect(attempt.items).toHaveLength(4)
    expect(JSON.stringify(attempt.items)).not.toContain('Parce que')
    const answered = await call<QuizAttempt>('PUT', `/quiz/attempts/${attempt.id}/answers/1`, { chosen: [0] })
    expect(answered.items[0]?.correct).toBeNull()
    reset()
    const done = await call<QuizAttempt>('POST', `/quiz/attempts/${attempt.id}/finish`)
    expect(done.items.every((i) => i.correct !== null && i.choices.some((c) => c.correct))).toBe(true)
    // Sans réponse, une question compte comme fausse.
    expect(done.items[1]).toMatchObject({ chosen: null, correct: false })
  })

  it('refuse de corriger deux fois la même question', async () => {
    const attempt = await start(true)
    await call('PUT', `/quiz/attempts/${attempt.id}/answers/1`, {
      chosen: [0],
    })
    await expect(call('PUT', `/quiz/attempts/${attempt.id}/answers/1`, { chosen: [1] })).rejects.toThrow('409')
    await expect(call('PUT', `/quiz/attempts/${attempt.id}/answers/2`, { chosen: [9] })).rejects.toThrow('Ce choix n’existe pas')
  })

  it('ne pose jamais une question écartée', async () => {
    const discarded = new Set(
      rows('quiz_question')
        .filter((q) => q.discarded)
        .map((q) => q.statement),
    )
    const { items } = await start(true, {
      levels: ['KNOWLEDGE', 'UNDERSTANDING', 'APPLICATION', 'REASONING'],
      count: 40,
    })
    expect(items).toHaveLength(11)
    expect(items.filter((i) => discarded.has(i.statement))).toEqual([])
  })

  it('n’enregistre rien quand le téléphone refuse d’écrire', async () => {
    const before = await reviews()
    const attempts = (await call<{ attempts: unknown[] }>('GET', `/courses/${course}/quiz`)).attempts.length
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    known(window.StudyHubAndroid).save = () => false
    await expect(start(true)).rejects.toThrow('Vérifie qu’il reste de la place')
    expect((await call<{ attempts: unknown[] }>('GET', `/courses/${course}/quiz`)).attempts).toHaveLength(attempts)
    expect(await reviews()).toEqual(before)
  })

  it('termine seul un examen dont le temps est écoulé', async () => {
    const open = known(rows('exam').find((e) => !e.finished_at))
    vi.setSystemTime(new Date(Date.parse(open.started_at) + 3 * 3600_000))
    const { summary } = await call<Exam>('GET', `/exams/${open.id}`)
    expect(summary.finishedAt).not.toBeNull()
  })

  it('dit qu’une action se fait sur l’ordinateur', async () => {
    await expect(call('POST', `/courses/${course}/quiz/generation`)).rejects.toThrow('Cette action se fait sur l’ordinateur')
  })

  describe('avec une copie plus récente', () => {
    const update = (tables: Record<string, object[]>) => {
      newer = Object.fromEntries(Object.entries(tables).map(([name, list]) => [`${name}.jsonl`, list]))
      reset()
    }
    const notes = () => call<Note[]>('GET', `/courses/${other}/notes`)

    it('additionne les révisions des deux appareils', async () => {
      const row = known(rows('flashcard_review')[0])
      const before = rows('flashcard_review').filter((r) => r.flashcard_id === row.flashcard_id).length
      await call('POST', `/flashcards/${row.flashcard_id}/reviews`, {
        number: before + 1,
        day: today,
        rating: 'GOOD',
      })
      const elsewhere = {
        ...row,
        number: before + 1,
        reviewed_at: '2026-12-29T18:00:00+00:00',
        day: today,
      }
      update({ flashcard_review: [...rows('flashcard_review'), elsewhere] })
      const { cards } = await call<{ cards: Flashcard[] }>('GET', `/courses/${course}/flashcards`)
      expect(cards.find((c) => c.id === row.flashcard_id)?.reviews).toBe(before + 2)
    })

    it('garde les deux textes d’une note modifiée des deux côtés', async () => {
      const note = known((await notes())[0])
      await call('PUT', `/notes/${note.id}`, {
        title: note.title,
        content: 'Écrit dehors',
        version: note.version,
      })
      update({
        course_note: rows('course_note').map((n) => (n.id === note.id ? { ...n, content: 'Écrit sur le PC', version: n.version + 1 } : n)),
      })
      const found = (await notes()).map((n) => [n.title, n.content])
      expect(found).toContainEqual([note.title, 'Écrit sur le PC'])
      expect(found).toContainEqual([`${note.title} (téléphone)`, 'Écrit dehors'])
      // Une seule fois, même après un redémarrage.
      reset()
      expect(await notes()).toHaveLength(found.length)
    })

    it('garde la note écrite dehors si le PC n’y a pas touché', async () => {
      const note = known((await notes())[0])
      await call('PUT', `/notes/${note.id}`, {
        title: note.title,
        content: 'Écrit dehors',
        version: note.version,
      })
      update({ subject: rows('subject') })
      expect((await notes()).find((n) => n.id === note.id)?.content).toBe('Écrit dehors')
      expect(await notes()).toHaveLength(2)
    })

    it('ne compte pas deux fois ce que l’ordinateur a déjà reçu', async () => {
      const seconds = async () => {
        const times = await call<{ courseId: string; day: string; seconds: number }[]>('GET', `/activity?since=${today}`)
        return times.find((t) => t.courseId === other && t.day === today)?.seconds ?? 0
      }
      const before = await seconds()
      const note = known((await notes())[0])
      await call('PUT', `/notes/${note.id}`, { title: note.title, content: 'Envoyé', version: note.version })
      await call('POST', '/activity', { courseId: other, day: today, seconds: 100 })
      const sent = last
      await call('POST', '/activity', { courseId: other, day: today, seconds: 50 })
      update({
        phone_import: [{ device_id: DEVICE, last_change: sent }, { device_id: 'autre', last_change: 9999 }],
        phone_note: [{ device_id: DEVICE, note_id: note.id, target_id: note.id, version: note.version + 1 }],
        phone_study_time: [{ device_id: DEVICE, course_id: other, day: today, seconds: 100 }],
        study_time: [...rows('study_time').filter((t) => t.course_id !== other || t.day !== today), { course_id: other, day: today, seconds: before + 100 }],
        // Reçue, puis changée sur l'ordinateur : c'est cette version qui compte.
        course_note: rows('course_note').map((n) => (n.id === note.id ? { ...n, content: 'Repris sur le PC', version: n.version + 2 } : n)),
      })
      expect(await seconds()).toBe(before + 150)
      expect((await notes()).map((n) => n.content)).toContain('Repris sur le PC')
      expect(await notes()).toHaveLength(2)
    })

    it('ne rouvre pas une série finie sur l’ordinateur', async () => {
      const open = known(rows('quiz_attempt').find((a) => !a.finished_at && a.course_id === other))
      await call('PUT', `/quiz/attempts/${open.id}/answers/1`, {
        chosen: [0],
      })
      update({
        quiz_attempt: rows('quiz_attempt').map((a) => (a.id === open.id ? { ...a, finished_at: '2026-12-29T18:00:00+00:00' } : a)),
      })
      expect((await call<QuizAttempt>('GET', `/quiz/attempts/${open.id}`)).finishedAt).toBe('2026-12-29T18:00:00+00:00')
    })
  })
})
