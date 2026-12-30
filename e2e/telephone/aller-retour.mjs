// Travaille au hasard sur le téléphone et sur l'ordinateur, chacun de son côté, puis réunit les deux plusieurs fois.
// Vérifie qu'aucune révision, réponse, note ni minute n'est perdue ou comptée deux fois, et que les deux finissent identiques.
//
// À lancer après `reference.mjs`, sur la même base jetable, jamais sur celle qui contient des cours :
//   STUDYHUB=http://127.0.0.1:8099 node aller-retour.mjs [graine] [tours]
//
// Par le partage de connexion plutôt que par des fichiers, avec les classes Java de l'application :
//   PARTAGE=172.17.0.1 CLASSES=android/build/test:android/build/classes:$ANDROID_JAR STUDYHUB=… node aller-retour.mjs
// PARTAGE est une adresse privée de cet ordinateur. Le serveur doit la lire dans STUDYHUB_NETWORK_FILE : « 172.17.0.1|Essai ».
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Le moteur du téléphone suit l'heure de l'appareil.
process.env.TZ = 'Europe/Paris'
const server = process.env.STUDYHUB
if (!server) throw new Error('Il manque STUDYHUB.')
let seed = Number(process.argv[2] ?? 1)
const rounds = Number(process.argv[3] ?? 8)
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
const pick = (list) => list[Math.floor(random() * list.length)]
const day = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date())

// --- Ordinateur

const realFetch = globalThis.fetch
const cookies = new Map()

async function computer(method, path, body) {
  const headers = { Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookies.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = cookies.get('XSRF-TOKEN')
  const response = await realFetch(`${server}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)
    if (value) cookies.set(name, value)
    else cookies.delete(name)
  }
  if (path === '/backup/file') return Buffer.from(await response.arrayBuffer())
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path} : ${response.status} ${text}`)
  return text ? JSON.parse(text) : undefined
}

// --- Téléphone : le vrai moteur de l'application, avec un enregistrement en mémoire à la place de SQLite

const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url))
const { createServer } = await import(pathToFileURL(createRequire(join(frontend, 'package.json')).resolve('vite')).href.replace('index.cjs', 'dist/node/index.js'))
const vite = await createServer({ root: frontend, mode: 'phone', server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' })
const engine = await vite.ssrLoadModule('/src/phone/server.ts')
const DEVICE = crypto.randomUUID()
let copy = {}
let last = 0
const saved = new Map()
const progression = () => ({ format: 1, device: DEVICE, last, changes: [...saved.values()].sort((a, b) => a.number - b.number) })
globalThis.window = globalThis
globalThis.StudyHubAndroid = {
  changes: () => JSON.stringify(progression()),
  save: (list) => {
    for (const c of JSON.parse(list)) saved.set(`${c.table} ${c.key}`, { ...c, number: ++last })
    return true
  },
  forget: (table, key) => saved.delete(`${table} ${key}`),
}
globalThis.fetch = (url, options) => {
  if (!String(url).startsWith('/donnees/')) return realFetch(url, options)
  const text = copy[String(url).slice('/donnees/'.length)]
  return Promise.resolve(text === undefined ? new Response(null, { status: 404 }) : new Response(text))
}

async function phone(method, path, body) {
  const response = await engine.respond(method, path, body)
  const text = await response.text()
  if (!response.ok) throw new Error(`Téléphone, ${method} ${path} : ${response.status} ${text}`)
  return text ? JSON.parse(text) : undefined
}

let older = null

// --- Partage de connexion

const sharing = process.env.PARTAGE
const application = sharing && mkdtempSync(join(tmpdir(), 'telephone-'))

/** Un échange complet : progression puis cours. Avec `cut`, le téléphone s'éteint après ce nombre d'octets. */
async function synchronize({ code, cut } = {}) {
  const file = join(application, 'progression.json')
  writeFileSync(file, JSON.stringify(progression()))
  const child = spawn('java', ['-cp', process.env.CLASSES, 'fr.studyhub.telephone.Rendezvous', sharing, '8490', application, file, ...(code ? [code] : [])], {
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, ...(cut && { COUPURE: String(cut) }) },
  })
  let text = ''
  for await (const chunk of child.stdout) text += chunk
  if (!text) {
    assert.ok(cut, 'Le téléphone n’a pas été appelé.')
    return null
  }
  const answer = JSON.parse(text)
  if (answer.changed) {
    older = copy
    const names = execFileSync('ls', [join(application, 'cours/donnees')], { encoding: 'utf8' }).split('\n').filter(Boolean)
    copy = Object.fromEntries(names.map((name) => [name, readFileSync(join(application, 'cours/donnees', name), 'utf8')]))
    engine.reset()
  }
  return answer
}

async function copyToPhone() {
  older = copy
  await computer('POST', '/backup')
  const folder = mkdtempSync(join(tmpdir(), 'aller-retour-'))
  try {
    writeFileSync(join(folder, 'a.zip'), await computer('GET', '/backup/file'))
    execFileSync('unzip', ['-q', join(folder, 'a.zip'), 'studyhub.json', 'donnees/*', '-d', folder])
    copy = { 'studyhub.json': readFileSync(join(folder, 'studyhub.json'), 'utf8') }
    const names = execFileSync('ls', [join(folder, 'donnees')], { encoding: 'utf8' }).split('\n').filter(Boolean)
    for (const name of names) copy[name] = readFileSync(join(folder, 'donnees', name), 'utf8')
  } finally {
    rmSync(folder, { recursive: true })
  }
  engine.reset()
}

// --- Ce qui a été fait, à retrouver à la fin

const done = { reviews: 0, seconds: 0, quizzes: new Set(), exams: new Set(), notes: new Set(), answers: new Set() }
let token = Date.now()
const used = {}
const all = await login()
const courses = ['Ordonnancement', 'Écriture'].map((title) => all.find((c) => c.title === title))

async function login() {
  await computer('GET', '/auth/status')
  await computer('POST', '/auth/login', { username: 'essai', password: 'mot-de-passe-essai' })
  await computer('GET', '/auth/status')
  return computer('GET', '/courses')
}

/** Les deux côtés ont les mêmes adresses : une même action sert pour les deux. */
const actions = {
  async review(api) {
    const { cards } = await api('GET', `/courses/${pick(courses).id}/flashcards`)
    // Peu de cartes : les deux appareils révisent souvent les mêmes.
    const card = pick(cards.filter((c) => c.status === 'KEPT').slice(0, 5))
    await api('POST', `/flashcards/${card.id}/reviews`, { number: card.reviews + 1, day, rating: pick(['AGAIN', 'HARD', 'GOOD']) })
    done.reviews++
  },
  async quiz(api) {
    const course = pick(courses)
    const { attempts } = await api('GET', `/courses/${course.id}/quiz`)
    const open = attempts.find((a) => !a.finishedAt)
    const quiz =
      open && random() < 0.7
        ? await api('GET', `/quiz/attempts/${open.id}`)
        : await api('POST', `/courses/${course.id}/quiz/attempts`, { levels: ['KNOWLEDGE', 'APPLICATION'], count: 4, immediate: random() < 0.5, mistakes: false })
    for (const item of quiz.items) if (item.correct === null && random() < 0.5) await api('PUT', `/quiz/attempts/${quiz.id}/answers/${item.number}`, { chosen: [0] })
    if (random() < 0.5) {
      await api('POST', `/quiz/attempts/${quiz.id}/finish`)
      done.quizzes.add(quiz.id)
    }
  },
  async exercise(api) {
    const list = (await api('GET', `/courses/${courses[0].id}/exercises`)).exercises.filter((e) => e.correction)
    const { id } = pick(list)
    const [current] = (await api('GET', `/exercises/${id}`)).attempts
    if (!current?.revealedAt || current.finishedAt) {
      const text = `<${++token}>`
      await api('PUT', `/exercises/${id}/answer`, { answer: `${current && !current.finishedAt ? current.answer : ''}${text}` })
      done.answers.add(text)
    }
    if (random() < 0.4) {
      await api('POST', `/exercises/${id}/correction`)
      await api('POST', `/exercises/${id}/result`, { result: 'PARTLY' })
    }
  },
  async note(api) {
    const course = pick(courses)
    const notes = await api('GET', `/courses/${course.id}/notes`)
    const note = notes.length && random() < 0.7 ? pick(notes) : await api('POST', `/courses/${course.id}/notes`)
    const text = `<${++token}>`
    await api('PUT', `/notes/${note.id}`, { title: note.title, content: note.content + text, version: note.version })
    done.notes.add(text)
  },
  async time(api) {
    await api('POST', '/activity', { courseId: pick(courses).id, day, seconds: 60 })
    done.seconds += 60
  },
  async reading(api) {
    const [document] = await api('GET', `/courses/${courses[0].id}/documents`)
    await api('PUT', `/documents/${document.id}/reading`, { page: pick([1, 2]) })
  },
  async exam(api) {
    if ((await api('GET', '/exams')).some((e) => !e.finishedAt)) return
    const { summary, items } = await api('POST', '/exams', {
      title: 'Au hasard', courseIds: courses.map((c) => c.id), questions: 4, levels: ['KNOWLEDGE', 'REASONING'], exercises: 1, difficulty: null, minutes: 60, shuffled: true,
    })
    for (const { number, question } of items) await api('PUT', `/exams/${summary.id}/answers/${number}`, question ? { chosen: [0] } : { answer: 'Réponse' })
    await api('POST', `/exams/${summary.id}/finish`)
    done.exams.add(summary.id)
  },
  async evaluate(api) {
    const exam = (await api('GET', '/exams')).find((e) => e.pending)
    if (!exam) return
    const { items } = await api('GET', `/exams/${exam.id}`)
    await api('PUT', `/exams/${exam.id}/results/${items.find((i) => i.exercise && !i.result).number}`, { result: 'PARTLY' })
  },
}

async function work(api, count) {
  for (let i = 0; i < count; i++) {
    const name = pick(Object.keys(actions))
    await actions[name](api)
    used[name] = (used[name] ?? 0) + 1
    // Deux gestes d'une vraie personne n'ont jamais lieu à la même milliseconde.
    await new Promise((next) => setTimeout(next, 3))
  }
}

// --- État complet, tel que l'interface le montre

const comparable = (value) => {
  if (Array.isArray(value)) return value.map(comparable)
  if (typeof value === 'number') return Math.round(value * 1e6) / 1e6
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+(Z|\+00:00)$/.test(value)) return new Date(value).toISOString()
  // `cards.courseId` répète le cours, `secondsLeft` bouge entre deux lectures.
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'secondsLeft').map(([k, v]) => [k, k === 'cards' && v && !Array.isArray(v) && typeof v === 'object' ? { ...comparable(v), courseId: null } : comparable(v)]))
  return value
}

async function state(api) {
  const found = {}
  const read = async (path) => (found[path] = await api('GET', path))
  for (const path of ['/notes/recent', '/activity?since=2026-01-01', '/progress?zone=Europe/Paris', '/documents/recent', `/reviews?day=${day}&extra=0`]) await read(path)
  for (const { id } of await read('/exams')) await read(`/exams/${id}`)
  for (const { id } of courses) {
    await read(`/courses/${id}/notes`)
    await read(`/courses/${id}/flashcards`)
    for (const attempt of (await read(`/courses/${id}/quiz`)).attempts) await read(`/quiz/attempts/${attempt.id}`)
    for (const exercise of (await read(`/courses/${id}/exercises`)).exercises) await read(`/exercises/${exercise.id}`)
  }
  found['/progress?zone=Europe/Paris'].planned.sort((a, b) => (a.day + a.courseId < b.day + b.courseId ? -1 : 1))
  // À égalité, l'ordre des questions souvent ratées est libre, et seules les premières sont montrées.
  found['/progress?zone=Europe/Paris'].misses = null
  return comparable(found)
}

const sum = (list, value) => list.reduce((all, item) => all + value(item), 0)
const totals = (all) => ({
  reviews: sum(courses, (c) => sum(all[`/courses/${c.id}/flashcards`].cards, (card) => card.reviews)),
  seconds: sum(all['/activity?since=2026-01-01'], (t) => t.seconds),
})

/** Chaque texte écrit d'un côté ou de l'autre se retrouve sur l'ordinateur. */
async function nothingLost(when) {
  let notes = ''
  for (const { id } of courses) notes += JSON.stringify(await computer('GET', `/courses/${id}/notes`))
  for (const text of done.notes) assert.ok(notes.includes(text), `Note ${text}, tour ${when}`)
  let answers = ''
  for (const { id } of (await computer('GET', `/courses/${courses[0].id}/exercises`)).exercises) answers += JSON.stringify(await computer('GET', `/exercises/${id}`))
  for (const text of done.answers) assert.ok(answers.includes(text), `Réponse ${text}, tour ${when}`)
}

// --- Tours

/** Un examen ouvert par `reference.mjs` empêcherait d'en commencer un autre. */
for (const { id, finishedAt } of await computer('GET', '/exams')) if (!finishedAt) await computer('POST', `/exams/${id}/finish`)
const start = totals(await state(computer))
if (sharing) {
  const { value } = await computer('POST', '/phones/code')
  assert.equal((await synchronize({ code: value })).changed, true)
} else await copyToPhone()
let imports = 0
let cuts = 0
for (let round = 1; round <= rounds; round++) {
  await work(phone, 12)
  await work(computer, 6)
  await work(phone, 4)
  // L'application se ferme et se rouvre.
  engine.reset()
  if (random() < 0.3) continue
  if (sharing) {
    // Parfois, le partage est coupé en plein échange, n'importe quand.
    while (random() < 0.6) if (!(await synchronize({ cut: 1 + Math.floor(random() ** 2 * 60_000) }))) cuts++
    const answer = await synchronize()
    assert.equal(answer.error, null)
    assert.equal(answer.sent, last)
    imports++
    await nothingLost(round)
    if (random() < 0.4) await work(phone, 5)
    continue
  }
  const file = progression()
  const first = await computer('POST', '/backup/phone', file)
  assert.equal(first.known, false)
  assert.equal(first.missing, 0)
  assert.equal((await computer('POST', '/backup/phone', file)).known, true, 'Le même fichier ne doit rien ajouter la seconde fois.')
  imports++
  await nothingLost(round)
  // Parfois, le travail continue avant la copie suivante, ou la copie n'est pas faite.
  if (random() < 0.4) await work(phone, 5)
  if (random() < 0.7) await copyToPhone()
  // Et parfois, c'est un ancien fichier qui est choisi par erreur.
  if (random() < 0.2 && older['studyhub.json']) {
    copy = older
    engine.reset()
  }
}
if (sharing) {
  await synchronize()
  assert.equal((await synchronize()).changed, false, 'Sans rien de nouveau, rien ne doit être renvoyé.')
} else {
  assert.equal(typeof (await computer('POST', '/backup/phone', progression())).known, 'boolean')
  await copyToPhone()
}

const here = await state(computer)
const there = await state(phone)
for (const path of Object.keys(here)) assert.deepEqual(there[path], here[path], path)
assert.deepEqual(Object.keys(there).sort(), Object.keys(here).sort())

const end = totals(here)
assert.equal(end.reviews, start.reviews + done.reviews, 'Révisions')
assert.equal(end.seconds, start.seconds + done.seconds, 'Temps')
for (const id of done.quizzes) assert.ok(here[`/quiz/attempts/${id}`]?.finishedAt, `Série ${id}`)
for (const id of done.exams) assert.ok(here[`/exams/${id}`]?.summary.finishedAt, `Examen ${id}`)
await nothingLost('fin')
await vite.close()
console.log(`${imports + 1} retours, ${sharing ? `${cuts} coupures, ` : ''}${done.reviews} révisions, ${done.seconds / 60} minutes, rien de perdu ni de doublé.`, used)
