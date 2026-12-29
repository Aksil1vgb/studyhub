// Fabrique une sauvegarde d'essai avec un vrai serveur, puis note ses réponses.
// `frontend/src/phone/server.test.ts` vérifie que le téléphone répond exactement la même chose.
//
// À lancer sur une base vide et jetable, jamais sur celle qui contient des cours :
// La base doit classer les titres comme le français : locale_provider icu, icu_locale 'fr'.
//   STUDYHUB=http://127.0.0.1:8099 PGURL=postgresql://… node reference.mjs dossier-de-sortie
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const server = process.env.STUDYHUB
const database = process.env.PGURL
const [out] = process.argv.slice(2)
if (!server || !database || !out) throw new Error('Il manque STUDYHUB, PGURL ou le dossier de sortie.')

// --- Accès au serveur

const cookies = new Map()

async function call(method, path, body) {
  const form = body instanceof FormData
  const headers = {
    Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
  }
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json'
  if (cookies.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = cookies.get('XSRF-TOKEN')
  const response = await fetch(`${server}/api${path}`, {
    method,
    headers,
    body: body === undefined || form ? body : JSON.stringify(body),
  })
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)
    if (value) cookies.set(name, value)
    else cookies.delete(name)
  }
  if (!response.ok) throw new Error(`${method} ${path} : ${response.status} ${await response.text()}`)
  if (path.endsWith('/backup/file')) return Buffer.from(await response.arrayBuffer())
  const text = await response.text()
  return text && response.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : text
}

const sql = (query) => execFileSync('psql', [database, '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', query], { encoding: 'utf8' })

/** Fait comme si tout ce qui est enregistré datait de `days` jours de plus. */
function wait(days) {
  const at = (table, ...columns) => `update ${table} set ${columns.map((c) => `${c} = ${c} - interval '${days} days'`).join(', ')};`
  sql(
    [
      at('quiz_answer', 'answered_at'),
      at('quiz_attempt', 'started_at', 'finished_at'),
      at('exercise_attempt', 'started_at', 'revealed_at', 'finished_at'),
      at('exam', 'started_at', 'finished_at'),
      at('exam_item', 'evaluated_at'),
      at('document_reading', 'opened_at'),
      at('course_note', 'created_at', 'updated_at'),
      at('learning_resource', 'created_at'),
      `update flashcard_review set day = day - ${days}, reviewed_at = reviewed_at - interval '${days} days';`,
      `update flashcard set due_on = due_on - ${days};`,
      // Dans cet ordre, deux jours ne se retrouvent jamais avec la même clé.
      ...sql('select distinct day from study_time order by day')
        .split('\n')
        .filter(Boolean)
        .map((d) => `update study_time set day = day - ${days} where day = '${d}';`),
    ].join('\n'),
  )
}

// --- Hasard reproductible

let seed = 20261229
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const pick = (list) => list[Math.floor(random() * list.length)]

const day = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date())

// --- Contenu

await call('GET', '/auth/status')
await call('POST', '/auth/setup', {
  username: 'essai',
  password: 'mot-de-passe-essai',
})
await call('GET', '/auth/status')

const LEVELS = ['KNOWLEDGE', 'UNDERSTANDING', 'APPLICATION', 'REASONING']
const pdf = readFileSync(new URL('../fichiers/ordonnancement.pdf', import.meta.url))
const slides = readFileSync(new URL('../fichiers/diapos.pptx', import.meta.url))
const scan = readFileSync(new URL('../fichiers/scan.pdf', import.meta.url))

async function upload(courseId, name, bytes, role) {
  const form = new FormData()
  form.append('role', role)
  form.append('file', new Blob([bytes]), name)
  return call('POST', `/courses/${courseId}/documents`, form)
}

const subjects = []
for (const [index, name] of ['Matière d’essai', 'Deuxième matière', 'Matière rangée'].entries()) {
  subjects.push(
    await call('POST', '/subjects', {
      name,
      description: index ? '' : 'Pour les essais',
      color: ['blue', 'green', 'red'][index],
      icon: 'book-open',
    }),
  )
}
const chapter = await call('POST', `/subjects/${subjects[0].id}/chapters`, {
  title: 'Chapitre 1',
})
const courses = []
for (const [subject, title, chapterId] of [
  [0, 'Ordonnancement', chapter.id],
  [0, 'Écriture', null],
  [0, 'eau et Été', null],
  [1, 'Zéro contenu', null],
  [2, 'Cours rangé', null],
]) {
  courses.push(
    await call('POST', `/subjects/${subjects[subject].id}/courses`, {
      title,
      description: '',
      chapterId,
    }),
  )
}
const documents = [
  await upload(courses[0].id, 'ordonnancement.pdf', pdf, 'COURS'),
  await upload(courses[0].id, 'scan.pdf', scan, 'TD'),
  await upload(courses[1].id, 'diapos.pptx', slides, 'COURS'),
  await upload(courses[1].id, 'memo.md', '# Mémo\n\nUn **texte** écrit à la main.\n', 'ANNEXE'),
]
await call('PUT', `/documents/${documents[0].id}/reading`, { page: 2 })
await call('PUT', `/documents/${documents[3].id}/reading`, { page: 1 })

const cards = []
for (const course of [courses[0], courses[1], courses[4]]) {
  for (let i = 1; i <= 14; i++) {
    cards.push(
      await call('POST', `/courses/${course.id}/flashcards`, {
        question: `Carte ${i} de ${course.title} ?`,
        answer: `Réponse ${i}`,
        explanation: i % 3 ? '' : `Explication ${i}`,
      }),
    )
  }
  for (let i = 1; i <= 12; i++) {
    const right = i % 4 === 0 ? 2 : 1
    await call('POST', `/courses/${course.id}/quiz/questions`, {
      level: LEVELS[i % 4],
      statement: i === 1 ? 'Que fait ce code ?\n\n```\nfor (int i = 0; i < 3; ++i) {\n  puts("a");\n}\n```' : `Question ${i} de ${course.title} ?`,
      choices: Array.from({ length: 4 }, (_, c) => ({
        text: `Choix ${c + 1}`,
        correct: c < right,
        explanation: `Parce que ${c + 1}`,
      })),
    })
  }
}
const exercises = []
for (let i = 1; i <= 5; i++) {
  exercises.push(
    await call('POST', `/courses/${courses[0].id}/exercises`, {
      title: `Exercice ${i}`,
      statement: `Énoncé ${i}`,
      difficulty: [null, 'EASY', 'MEDIUM', 'HARD', 'EASY'][i - 1],
      notions: i % 2 ? ['notion'] : [],
      hint: i % 2 ? `Indice ${i}` : '',
      method: '',
      solution: i === 5 ? '' : `Solution ${i}`,
      mistakes: '',
    }),
  )
}
const visuals = [
  {
    kind: 'AUTOMATON',
    states: ['q0', 'q1'],
    initial: ['q0'],
    accepting: ['q1'],
    transitions: [{ from: 'q0', symbol: 'a', to: 'q1' }],
  },
  {
    kind: 'SCHEDULING',
    processes: [
      { name: 'P1', arrival: 0, duration: 3 },
      { name: 'P2', arrival: 1, duration: 2 },
    ],
    quantum: 1,
  },
]
for (const config of visuals)
  await call('POST', `/courses/${courses[0].id}/visuals`, {
    title: `Visuel ${config.kind}`,
    note: 'Une note',
    config,
  })
for (const [section, content] of [
  ['NOTION', 'Première notion'],
  ['DEFINITION', 'Une définition'],
  ['NOTION', 'Seconde notion'],
]) {
  await call('POST', `/courses/${courses[0].id}/summary/points`, {
    section,
    content,
  })
}
for (const text of ['Première note', 'Seconde note']) {
  const note = await call('POST', `/courses/${courses[1].id}/notes`)
  await call('PUT', `/notes/${note.id}`, {
    title: text,
    content: `**${text}** au clavier`,
    version: note.version,
  })
}

// Comme si un modèle avait écrit une partie du contenu, avec sa source et la correction de l'enseignant.
sql(`
  update learning_resource set origin = 'AI' where id in (select id from flashcard union select id from quiz_question);
  update flashcard set status = 'PROPOSED' where question like 'Carte 14%';
  update flashcard set status = 'REJECTED' where question like 'Carte 13%';
  update quiz_question set discarded = true where statement like 'Question 12%';
  insert into resource_source (resource_id, owner_id, document_id, title, section, page_start, page_end, excerpt)
    select r.id, r.owner_id, '${documents[0].id}', 'ordonnancement', 'Partie 1', 1, 2, 'Passage du cours' from learning_resource r where r.origin = 'AI' and r.course_id = '${courses[0].id}';
  insert into exercise_correction (exercise_id, owner_id, document_id, title, section, page_start, page_end, excerpt)
    select id, owner_id, '${documents[1].id}', 'Corrigé', '', 1, 1, 'Correction recopiée' from exercise where title = 'Exercice 2';
  update learning_resource set origin = 'AI' where id = (select id from exercise where title = 'Exercice 3');
  update exercise set guide_origin = 'AI' where title in ('Exercice 3', 'Exercice 4');
  insert into document_page (version_id, owner_id, number, content)
    select v.id, v.owner_id, n, 'Diapo ' || n from document_version v, generate_series(1, 2) n where v.format = 'PPTX' on conflict do nothing;
`)

// --- Plus d'un mois d'activité

async function quiz(course, { immediate, skill, finish = true, mistakes = false }) {
  let attempt = await call('POST', `/courses/${course.id}/quiz/attempts`, {
    levels: LEVELS,
    count: 6,
    immediate,
    mistakes,
  })
  for (const item of attempt.items) {
    if (random() < 0.1) continue
    const right = item.choices.flatMap((c, i) => (['Choix 1', ...(item.multiple ? ['Choix 2'] : [])].includes(c.text) ? [i] : []))
    const chosen = random() < skill ? right : [item.choices.findIndex((c) => c.text === 'Choix 4')]
    attempt = await call('PUT', `/quiz/attempts/${attempt.id}/answers/${item.number}`, { chosen })
  }
  if (finish) await call('POST', `/quiz/attempts/${attempt.id}/finish`)
}

for (const pause of [5, 3, 9, 1, 2, 6, 4, 8, 1, 0]) {
  for (const { card } of (await call('GET', `/reviews?day=${day()}&extra=0`)).questions) {
    if (random() < 0.25) continue
    let number = card.reviews
    let rating
    do {
      rating = pick(['AGAIN', 'HARD', 'GOOD', 'GOOD', 'EASY'])
      await call('POST', `/flashcards/${card.id}/reviews`, {
        number: ++number,
        day: day(),
        rating,
      })
    } while (rating === 'AGAIN' && random() < 0.7)
  }
  await quiz(courses[0], { immediate: random() < 0.5, skill: 0.9 })
  await quiz(courses[1], { immediate: true, skill: 0.3 })
  const exercise = pick(exercises.slice(0, 4))
  if (random() < 0.8) await call('POST', `/exercises/${exercise.id}/attempts`)
  await call('PUT', `/exercises/${exercise.id}/answer`, {
    answer: 'Ma réponse',
  })
  await call('POST', `/exercises/${exercise.id}/correction`)
  await call('POST', `/exercises/${exercise.id}/result`, {
    result: pick(['SOLVED', 'PARTLY', 'FAILED']),
  })
  for (const course of courses.slice(0, 2))
    await call('POST', '/activity', {
      courseId: course.id,
      day: day(),
      seconds: 60 + Math.floor(random() * 60),
    })
  if (pause) wait(pause)
}
for (const [shuffled, skill, finish] of [
  [true, 1, true],
  [false, 0.5, true],
  [true, 0.5, false],
]) {
  const { summary, items } = await call('POST', '/exams', {
    title: `Examen ${skill}`,
    courseIds: courses.slice(0, 2).map((c) => c.id),
    questions: 8,
    levels: LEVELS,
    exercises: 2,
    difficulty: null,
    minutes: 60,
    shuffled,
  })
  for (const { number, question } of items) {
    const answer = question
      ? {
          chosen: question.choices.flatMap((c, i) =>
            random() < skill && ['Choix 1', ...(question.multiple ? ['Choix 2'] : [])].includes(c.text) ? [i] : [],
          ),
        }
      : { answer: 'Réponse rédigée' }
    await call('PUT', `/exams/${summary.id}/answers/${number}`, answer)
  }
  if (!finish) continue
  await call('POST', `/exams/${summary.id}/finish`)
  for (const { number, exercise } of items)
    if (exercise && random() < 0.8)
      await call('PUT', `/exams/${summary.id}/results/${number}`, {
        result: 'SOLVED',
      })
}
// Un essai, une série et des indices en cours, puis un document et une question supprimés après coup.
await call('POST', `/exercises/${exercises[0].id}/hint`)
await quiz(courses[0], { immediate: true, skill: 0.5, finish: false })
await quiz(courses[1], { immediate: false, skill: 0.5, finish: false })
await call('POST', `/subjects/${subjects[2].id}/archive`)
await call('DELETE', `/documents/${documents[1].id}`)
await call('DELETE', `/quiz/questions/${(await call('GET', `/courses/${courses[1].id}/quiz/questions`))[2].id}`)

// --- Réponses à retrouver

const paths = [
  '/subjects?archived=false',
  '/subjects?archived=true',
  '/courses',
  '/documents/counts',
  '/documents/recent',
  '/notes/recent',
  '/activity?since=2026-01-01',
  '/exams',
  '/exams/pool',
]
paths.push(`/progress?zone=Europe/Paris`, `/reviews?day=${day()}&extra=0`, `/reviews?day=${day()}&extra=10`)
for (const { id } of subjects) paths.push(`/subjects/${id}/outline`)
for (const { id } of courses) {
  paths.push(`/courses/${id}`, `/courses/${id}/progress?zone=Europe/Paris`, `/reviews?day=${day()}&extra=0&courseId=${id}`)
  for (const part of ['documents', 'notes', 'summary', 'visuals', 'flashcards', 'quiz', 'exercises']) paths.push(`/courses/${id}/${part}`)
  for (const attempt of (await call('GET', `/courses/${id}/quiz`)).attempts) paths.push(`/quiz/attempts/${attempt.id}`)
  for (const visual of (await call('GET', `/courses/${id}/visuals`)).visuals) paths.push(`/visuals/${visual.id}`)
}
for (const { id } of exercises) paths.push(`/exercises/${id}`)
for (const { id } of documents) if (id !== documents[1].id) paths.push(`/documents/${id}`)
for (const { id } of await call('GET', '/exams')) paths.push(`/exams/${id}`)

const answers = {}
for (const path of paths)
  answers[path] = {
    at: new Date().toISOString(),
    body: await call('GET', path),
  }
await call('POST', '/backup')
writeFileSync(join(out, 'sauvegarde.zip'), await call('GET', '/backup/file'))
writeFileSync(join(out, 'reponses.json'), JSON.stringify(answers))
console.log(`${paths.length} réponses notées, ${cards.length} cartes.`)
