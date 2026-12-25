/**
 * Range un dossier de cours dans StudyHub en suivant un plan : matières, chapitres, cours, documents et rôles.
 * Le plan est un fichier JSON personnel. Rien n'est supprimé ni modifié dans l'application :
 * ce qui existe déjà est gardé, donc l'import peut être relancé après une interruption.
 *
 * usage : node importer.mjs <plan.json> <dossier> <adresse de StudyHub>
 */
import { access, readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

const [planFile, folder, base] = process.argv.slice(2)
const ROLES = ['COURS', 'TD', 'TP', 'CORRECTION', 'ANNALE', 'ANNEXE']
const cookies = new Map()

async function call(method, path, body) {
  const headers = { Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') }
  if (cookies.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = decodeURIComponent(cookies.get('XSRF-TOKEN'))
  const isForm = body instanceof FormData
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${base}/api${path}`, {
    method, headers, body: body === undefined || isForm ? body : JSON.stringify(body),
  })
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)
    cookies.set(name, value)
  }
  const text = await response.text()
  if (!response.ok) {
    let detail = text
    try { detail = JSON.parse(text).detail ?? text } catch { /* La réponse n'est pas du JSON. */ }
    throw Object.assign(new Error(detail || `Erreur ${response.status}`), { status: response.status })
  }
  return text && response.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : undefined
}

/** Lit une ligne au clavier. Un mot de passe n'est jamais affiché. */
function ask(question, hidden = false) {
  process.stdout.write(question)
  const input = process.stdin
  input.setRawMode(true)
  input.setEncoding('utf8')
  input.resume()
  return new Promise((resolve) => {
    let answer = ''
    const read = (chunk) => {
      for (const key of chunk) {
        if (key === '\u0003') process.exit(1)
        if (key === '\r' || key === '\n') {
          input.off('data', read)
          input.setRawMode(false)
          input.pause()
          process.stdout.write('\n')
          return resolve(answer)
        }
        if (key === '\u007f' || key === '\b') {
          if (answer && !hidden) process.stdout.write('\b \b')
          answer = answer.slice(0, -1)
        } else if (key >= ' ') {
          answer += key
          if (!hidden) process.stdout.write(key)
        }
      }
    }
    input.on('data', read)
  })
}

async function logIn() {
  if (!(await call('GET', '/auth/status')).initialized) {
    throw new Error("Crée d'abord ton compte dans StudyHub, puis relance l'import.")
  }
  console.log('\nConnecte-toi avec ton compte StudyHub. Le mot de passe ne s\'affiche pas pendant que tu le tapes.')
  for (;;) {
    try {
      await call('POST', '/auth/login', {
        username: await ask("Nom d'utilisateur : "), password: await ask('Mot de passe : ', true),
      })
      // Le jeton de sécurité change à la connexion.
      await call('GET', '/auth/status')
      return
    } catch (error) {
      if (![400, 401, 429].includes(error.status)) throw error
      console.log(error.message)
    }
  }
}

const same = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()
const documentsOf = (subject) => subject.chapitres.flatMap((chapter) => chapter.cours.flatMap((course) => course.documents))

async function check(plan) {
  const problems = []
  for (const { fichier, role } of plan.matieres.flatMap(documentsOf)) {
    if (!ROLES.includes(role)) problems.push(`${fichier} : rôle inconnu « ${role} »`)
    await access(join(folder, fichier)).catch(() => problems.push(`${fichier} : introuvable`))
  }
  if (problems.length) throw new Error(`Le plan ne correspond pas au dossier. Rien n'a été importé.\n  ${problems.join('\n  ')}`)
}

async function importDocument(courseId, { fichier, role, titre }) {
  const form = new FormData()
  form.append('role', role)
  form.append('file', new Blob([await readFile(join(folder, fichier))]), basename(fichier))
  const created = await call('POST', `/courses/${courseId}/documents`, form)
  await call('PUT', `/documents/${created.id}`, { courseId, title: titre, role })
}

async function importSubject(planned, count) {
  let subject = (await call('GET', '/subjects')).find((s) => same(s.name, planned.nom))
  if (subject?.archived) {
    console.log(`\n${planned.nom} : matière archivée, laissée telle quelle.`)
    return
  }
  subject ??= await call('POST', '/subjects', {
    name: planned.nom, description: planned.description ?? '', color: planned.couleur, icon: planned.icone,
  })
  console.log(`\n${planned.nom}`)

  const { chapters, courses } = await call('GET', `/subjects/${subject.id}/outline`)
  const present = (await Promise.all(courses.map((c) => call('GET', `/courses/${c.id}/documents`)))).flat()
  for (const chapter of planned.chapitres) {
    for (const course of chapter.cours) {
      const missing = []
      for (const document of course.documents) {
        const { size } = await stat(join(folder, document.fichier))
        // Cherché dans toute la matière : un document déplacé ou renommé dans l'application n'est pas réimporté.
        const known = present.some((d) => same(d.originalName, basename(document.fichier)) && d.sizeBytes === size)
        if (known) count.kept++
        else missing.push(document)
      }
      if (!missing.length) continue

      let target = courses.find((c) => same(c.title, course.titre))
      if (!target) {
        let parent = chapters.find((c) => same(c.title, chapter.titre))
        if (!parent) chapters.push(parent = await call('POST', `/subjects/${subject.id}/chapters`, { title: chapter.titre }))
        target = await call('POST', `/subjects/${subject.id}/courses`, {
          title: course.titre, description: '', chapterId: parent.id,
        })
        courses.push(target)
      }
      for (const document of missing) {
        try {
          await importDocument(target.id, document)
          count.added++
          console.log(`  ${course.titre} : ${document.titre}`)
        } catch (error) {
          if (!error.status) throw error
          count.failed.push(`${document.fichier} : ${error.message}`)
        }
      }
    }
  }
}

try {
  const plan = JSON.parse((await readFile(planFile, 'utf8')).replace(/^\uFEFF/, ''))
  await check(plan)
  console.log(`${plan.matieres.length} matières et ${plan.matieres.flatMap(documentsOf).length} documents dans le plan.`)
  await logIn()
  const count = { added: 0, kept: 0, failed: [] }
  for (const subject of plan.matieres) await importSubject(subject, count)
  console.log(`\nTerminé : ${count.added} documents ajoutés, ${count.kept} déjà présents, ${count.failed.length} refusés.`)
  for (const failure of count.failed) console.log(`  ${failure}`)
  process.exitCode = count.failed.length ? 1 : 0
} catch (error) {
  console.error(`\n${error.cause?.code ? `StudyHub ne répond pas (${error.cause.code}). Lance Demarrer.cmd puis recommence.` : error.message}`)
  process.exitCode = 1
}
