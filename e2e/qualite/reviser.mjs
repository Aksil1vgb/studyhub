/**
 * Fait rédiger synthèses, cartes et questions par le vrai modèle par défaut. Seulement sur une instance vide, jamais sur la tienne :
 * voir docs/guide.md. Usage : node reviser.mjs [adresse] [dossier de PDF]
 *
 * Sans dossier, lit les cours inventés. L'écran ne montre que des nombres : le contenu, tiré de vrais cours, va
 * seulement dans `resultats-reviser.md`, à relire sur cet ordinateur.
 */
import { readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { call, invented, prepare, until } from './instance.mjs'

const folder = process.argv[3] ? pathToFileURL(`${resolve(process.argv[3])}/`) : invented
const files = await readdir(folder)
const documents = await prepare(files.filter((f) => f.endsWith('.pdf')).map((f) => f.slice(0, -4)), folder)
const courses = await call('GET', '/courses')
const line = (text) => text.replace(/\s+/g, ' ')
const tally = (values) => Object.entries(Object.groupBy(values, (v) => v)).map(([v, all]) => `${v} ${all.length}`).join(', ')
const report = []

for (const { documentId, courseId, pageCount, ocrPages, emptyPages } of documents) {
  const { title } = courses.find((c) => c.id === courseId)
  const { items, sections } = await call('GET', `/documents/${documentId}/analysis`)
  console.log(`\n=== ${title} : ${pageCount} pages, ${ocrPages} scannées, ${emptyPages} vides, ${sections.length} titres. Repérés sans modèle : ${tally(items.map((i) => i.type)) || 'aucun passage'}`)
  report.push(`# ${title}`)
  for (const material of ['summary', 'flashcards', 'quiz', 'exercises']) {
    const path = `/courses/${courseId}/${material}`
    const start = Date.now()
    await call('POST', `${path}/writing`, { documentIds: [documentId] })
    await until(material, async () => !(await call('GET', path)).writing.running, 1_800_000)
    const { writing, points, cards, exercises } = await call('GET', path)
    const questions = material === 'quiz' ? await call('GET', `${path}/questions`) : null
    // `/complete` donne la correction sans commencer d'essai.
    const written = exercises && (await Promise.all(exercises.map((e) => call('GET', `/exercises/${e.id}/complete`))))
    const all = points ?? cards ?? questions ?? written
    const covered = new Set(all.flatMap(({ source: s }) => Array.from({ length: s.pageEnd - s.pageStart + 1 }, (_, i) => s.pageStart + i)))
    const text = all.map((e) => e.guide ? `${e.statement} ${e.guide.solution}` : e.content ?? (e.statement ? `${e.statement} ${e.choices.map((c) => `${c.text} ${c.explanation}`).join(' ')}` : `${e.question} ${e.answer}`))
    console.log(`${material} : ${writing.found} en ${Math.round((Date.now() - start) / 1000)} s, ${writing.skipped} pages illisibles ${writing.error ?? ''}`)
    console.log(`  pages citées : ${covered.size} sur ${pageCount}, sans rien : ${Array.from({ length: pageCount }, (_, i) => i + 1).filter((p) => !covered.has(p)).join(' ') || 'aucune'}`)
    if (points) console.log(`  rubriques : ${tally(points.map((p) => (p.origin === 'DOCUMENT' ? `${p.section} copié` : p.section)))}`)
    if (questions) console.log(`  niveaux : ${tally(questions.map((q) => q.level)) || 'aucun'}, ${questions.filter((q) => q.choices.filter((c) => c.correct).length > 1).length} à plusieurs réponses`)
    if (written) console.log(`  difficultés : ${tally(written.map((e) => e.difficulty)) || 'aucune'}`)
    console.log(`  plus long : ${Math.max(0, ...text.map((t) => t.length))} caractères, caractères abîmés dans ${text.filter((t) => /[\uFFFD\uE000-\uF8FF]|\(cid:/.test(t)).length}, en anglais : ${text.filter((t) => /\b(the|which|with|what)\b/i.test(t)).length}`)
    report.push({ summary: '## Synthèse', flashcards: '## Cartes', quiz: '## Questions', exercises: '## Exercices' }[material])
    for (const { section, content, question, answer, level, title: name, guide, difficulty, statement, choices, origin, source } of all) {
      if (guide) report.push(`### ${name} (${difficulty})`, statement, ...Object.entries(guide).map(([part, value]) => `**${part}** : ${value}`))
      else if (statement) report.push(`- **${line(statement)}** (${level})`, ...choices.map((c) => `  - ${c.correct ? 'JUSTE' : 'faux'} : ${line(c.text)}. ${line(c.explanation)}`))
      else report.push(section ? `- **${section}${origin === 'DOCUMENT' ? ', copié' : ''}** ${line(content)}` : `- **${line(question)}** ${line(answer)}`)
      if (origin === 'AI') report.push(`  - page ${source.pageStart} : « ${line(source.excerpt)} »`)
    }
  }
  await writeFile('resultats-reviser.md', report.join('\n'))
}
