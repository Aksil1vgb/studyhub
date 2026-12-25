/**
 * Mesure la qualité des réponses tirées des documents, avec les vrais modèles.
 * Seulement sur une instance vide, jamais sur la tienne : voir docs/guide.md. Usage : node mesure.mjs [adresse] [modèle]
 */
import { writeFile } from 'node:fs/promises'
import { call, prepare, until } from './instance.mjs'
import { questions } from './questions.mjs'

const model = process.argv[3] ?? 'qwen3:8b'
const names = [...new Set(questions.flatMap((q) => q.document ?? []))]
await prepare(names)
const indexing = Date.now()
await until('indexation', async () => (await call('GET', '/search/status')).courses.length === names.length, 300_000)
console.log(`Documents prêts pour la recherche en ${((Date.now() - indexing) / 1000).toFixed(1)} s`)

const results = []
for (const q of questions) {
  const { conversation } = await call('POST', '/conversations', { question: q.texte })
  const start = Date.now()
  await call('POST', `/conversations/${conversation.id}/answer`, { model, thinking: false, documents: true })
  const { messages } = await call('GET', `/conversations/${conversation.id}`)
  const answer = messages[1] ?? { origin: 'ERREUR', content: '', sources: [] }
  const right = (s) => s.title === q.document && s.pageStart <= q.page && q.page <= s.pageEnd
  const result = {
    question: q.texte, attendu: q.document ? `${q.document} p. ${q.page}` : 'absent', origine: answer.origin,
    retrouve: answer.sources.some(right), cite: answer.sources.some((s) => s.cited && right(s)),
    sansCitation: answer.origin === 'DOCUMENTS' && !answer.sources.some((s) => s.cited),
    juste: q.mots?.some((mot) => answer.content.toLowerCase().includes(mot.toLowerCase())) ?? null,
    secondes: (Date.now() - start) / 1000, reponse: answer.content,
  }
  results.push(result)
  const ok = q.document ? result.cite && result.juste : answer.origin === 'NOT_FOUND'
  console.log(`${ok ? 'OK ' : 'NON'} ${result.secondes.toFixed(1)} s  ${q.texte}  [${result.attendu}, ${answer.origin}${result.retrouve ? ', retrouvé' : ''}${result.cite ? ', cité' : ''}]`)
}
const present = results.filter((r) => r.attendu !== 'absent')
const absent = results.filter((r) => r.attendu === 'absent')
const rate = (list, test) => `${list.filter(test).length}/${list.length}`
console.log(`
Bon passage retrouvé        ${rate(present, (r) => r.retrouve)}   (objectif : 85 %)
Bon passage cité            ${rate(present, (r) => r.cite)}
Mot attendu dans la réponse ${rate(present, (r) => r.juste)}
Refus à tort                ${rate(present, (r) => r.origine === 'NOT_FOUND')}   (objectif : 10 % au plus)
Absence bien signalée       ${rate(absent, (r) => r.origine === 'NOT_FOUND')}   (objectif : 5 sur 6)
Réponse sans citation       ${rate(results, (r) => r.sansCitation)}`)
await writeFile('resultats.json', JSON.stringify(results, null, 2))
