/**
 * Compare les rangements proposés par le vrai modèle par défaut à un plan écrit à la main. Seulement sur une instance vide,
 * jamais sur la tienne : voir docs/guide.md. Usage : node ranger.mjs [adresse] [plan.json] [autres]
 *
 * Le plan a la forme décrite dans `docs/guide.md`. Sans plan, range les cours inventés dans une instance sans matière.
 * Avec « autres », prend des fichiers absents du premier essai : une consigne corrigée d'après un essai se vérifie sur d'autres.
 * L'écran ne montre que des nombres pour de vrais cours : le détail va dans `resultats-ranger.md`, à relire sur cet ordinateur.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { call, invented, until } from './instance.mjs'

const SAMPLE = 40
const planPath = process.argv[3]
const others = process.argv[4] === 'autres'
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
const report = []

if ((await call('GET', '/auth/status')).initialized) throw new Error('Cette instance contient déjà un compte. Utilise une instance vide.')
await call('POST', '/auth/setup', { username: 'mesure', password: crypto.randomUUID() })
await call('GET', '/auth/status')

/** Demande où ranger ces fichiers : {path, ...}. */
async function propose(files) {
  const start = Date.now()
  const texts = []
  for (const { path } of files) {
    const form = new FormData()
    form.append('file', new Blob([await readFile(path)]), basename(path))
    texts.push({ name: basename(path), text: (await call('POST', '/sorting/files', form)).text })
  }
  const read = Date.now()
  await call('POST', '/sorting', { files: texts })
  await until('rangement', async () => !(await call('GET', '/sorting')).job.running, 1_800_000)
  const { job, proposals } = await call('GET', '/sorting')
  console.log(`${files.length} fichiers, dont ${texts.filter((t) => !t.text).length} sans texte. Lecture ${Math.round((read - start) / 1000)} s, modèle ${Math.round((Date.now() - read) / 1000)} s. ${job.error ?? ''}`)
  return files.map((file, i) => ({ ...file, found: proposals[i] ?? null }))
}
const score = (name, results, test) => console.log(`  ${name} : ${results.filter(test).length} sur ${results.length}`)
const detail = (title, results) =>
  report.push(`# ${title}`, ...results.map(({ path, subject, course, role, found: f }) => `- ${basename(path)}\n  - attendu : ${subject} / ${course} / ${role}\n  - proposé : ${f ? `${f.subject} / ${f.chapter} / ${f.course} / ${f.role}` : 'rien'}`))

if (!planPath) {
  const files = (await readdir(invented)).filter((f) => f.endsWith('.pdf'))
  for (const { path, found } of await propose(files.map((f) => ({ path: fileURLToPath(new URL(encodeURIComponent(f), invented)) })))) console.log(basename(path), found)
  process.exit()
}

const plan = JSON.parse(await readFile(planPath, 'utf8'))
const root = plan.dossier.replace('%USERPROFILE%', process.env.USERPROFILE ?? '').replaceAll('\\', '/')
const all = plan.matieres.flatMap((m) => m.chapitres.flatMap((h) => h.cours.flatMap((c) => c.documents.map((d) => ({ path: join(root, d.fichier), subject: m.nom, course: c.titre, role: d.role })))))
const spread = (list, n) => list.filter((_, i) => Math.floor((i * n) / list.length) !== Math.floor(((i - 1) * n) / list.length)).slice(0, n)

/** Matières entières cachées au modèle : il doit en proposer une nouvelle. */
const sizes = plan.matieres.map((m) => ({ name: m.nom, files: all.filter((f) => f.subject === m.nom) })).sort((a, b) => a.files.length - b.files.length)
const hidden = sizes.slice(Math.floor(sizes.length / 2) - 1).slice(0, 2)

for (const m of plan.matieres) {
  if (hidden.some((h) => h.name === m.nom)) continue
  const subject = await call('POST', '/subjects', { name: m.nom, description: '', color: 'bleu', icon: 'livre' })
  for (const h of m.chapitres) {
    const chapter = await call('POST', `/subjects/${subject.id}/chapters`, { title: h.titre })
    for (const c of h.cours) await call('POST', `/subjects/${subject.id}/courses`, { title: c.titre, description: '', chapterId: chapter.id })
  }
}
const known = (name) => plan.matieres.some((m) => same(m.nom, name) && !hidden.some((h) => h.name === m.nom))

console.log('\n=== Matières déjà dans StudyHub')
const candidates = all.filter((f) => known(f.subject))
const first = spread(candidates, SAMPLE)
const placed = await propose(others ? spread(candidates.filter((f) => !first.includes(f)), SAMPLE) : first)
score('bonne matière', placed, (r) => r.found && same(r.found.subject, r.subject))
score('bon cours', placed, (r) => r.found && same(r.found.subject, r.subject) && same(r.found.course, r.course))
score('bon type', placed, (r) => r.found?.role === r.role)
score('cours laissé à compléter', placed, (r) => r.found && !r.found.course)
score('mis dans une autre matière existante', placed, (r) => r.found && !same(r.found.subject, r.subject) && known(r.found.subject))
detail('Matières déjà dans StudyHub', placed)

for (const [i, { name, files }] of hidden.entries()) {
  console.log(`\n=== Matière nouvelle ${i + 1}`)
  const results = await propose(spread(files, 12))
  const names = new Set(results.filter((r) => r.found && !known(r.found.subject)).map((r) => r.found.subject))
  score('mis dans une matière nouvelle', results, (r) => r.found && !known(r.found.subject))
  console.log(`  noms différents pour cette matière : ${names.size}`)
  score('bon type', results, (r) => r.found?.role === r.role)
  detail(`Matière nouvelle : ${name}`, results)
}
await writeFile('resultats-ranger.md', report.join('\n'))
