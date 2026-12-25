/**
 * Faux Ollama et faux fournisseur en ligne pour les parcours : mêmes adresses, réponses fixes, aucun modèle.
 * Lancé par Playwright. Écoute sur toutes les adresses pour être joignable depuis Docker.
 */
import { createServer } from 'node:http'

const models = [
  { name: 'qwen3:8b', size: 5_225_388_164, digest: 'a', details: { parameter_size: '8.2B', quantization_level: 'Q4_K_M' } },
  { name: 'petit:1b', size: 900_000_000, digest: 'b', details: { parameter_size: '1B', quantization_level: 'Q4_0' } },
]
const answer = `Un **processus** a sa propre mémoire, un *thread* la partage.

| | Processus | Thread |
|---|---|---|
| Mémoire | séparée | partagée |

\`\`\`c
pid_t pid = fork();
\`\`\`
`
/** Réponses au format demandé, reconnu à sa liste principale. Elles portent sur fichiers/ordonnancement.pdf. */
const structured = {
  elements: [
    { type: 'DEFINITION', titre: 'Quantum', page: 2, debut: 'On appelle quantum la durée maximale', fin: 'avant d’être interrompu.' },
    { type: 'THEOREM', titre: 'Inventé', page: 1, debut: 'Tout processus finit par rendre', fin: 'le processeur.' },
  ],
  points: [
    { rubrique: 'NOTION', texte: 'L’ordonnanceur choisit quel processus prêt reçoit le processeur.', page: 2, citation: 'L’ordonnanceur choisit le prochain processus élu parmi ceux qui sont prêts.' },
    { rubrique: 'PITFALL', texte: 'Un processus bloqué ne consomme pas de temps de calcul, même si son programme semble ouvert.', page: 1, citation: 'Il passe à l’état bloqué quand il attend une lecture sur le disque.' },
    { rubrique: 'MEMORIZE', texte: 'Trois états : prêt, élu, bloqué.', page: 1, citation: 'Un processus est prêt, élu ou bloqué.' },
    { rubrique: 'NOTION', texte: 'Inventé.', page: 1, citation: 'Tout processus finit par rendre le processeur.' },
  ],
  objectifs: [
    { texte: 'Distinguer un programme d’un processus.', point: 1 },
    { texte: 'Calculer le temps moyen d’attente avec un diagramme de Gantt.', point: 3 },
    { texte: 'Inventé.', point: 99 },
  ],
  cartes: [
    { question: 'Quels sont les trois états d’un processus ?', reponse: 'Prêt, élu et bloqué', page: 1, citation: 'Un processus est prêt, élu ou bloqué.' },
    { question: 'Qu’appelle-t-on quantum ?', reponse: 'La durée maximale pendant laquelle un processus garde le processeur avant d’être interrompu', page: 2, citation: 'On appelle quantum la durée maximale pendant laquelle un processus garde le processeur avant d’être interrompu.' },
    { question: 'Combien de temps un processus attend-il au plus avec le tourniquet, pour n processus prêts et un quantum q ?', reponse: '(n − 1)q', page: 2, citation: 'un processus attend au plus (n − 1)q avant d’être élu.' },
    { question: 'Question inventée ?', reponse: 'Inventée', page: 1, citation: 'Tout processus finit par rendre le processeur.' },
  ],
}
const quiz = [
  {
    niveau: 'CONNAISSANCE', question: 'Quels sont les états possibles d’un processus ?', page: 1, citation: 'Un processus est prêt, élu ou bloqué.',
    choix: [['Prêt', true], ['Élu', true], ['Bloqué', true], ['Compilé', false]],
  },
  {
    niveau: 'COMPREHENSION', question: 'Pourquoi un processus passe-t-il à l’état bloqué ?', page: 1, citation: 'Il passe à l’état bloqué quand il attend une lecture sur le disque.',
    choix: [['Il attend une lecture sur le disque', true], ['Son quantum est écoulé', false], ['Il vient d’être créé', false], ['Un autre processus est élu', false]],
  },
  {
    niveau: 'APPLICATION', question: 'Avec le tourniquet, 5 processus prêts et un quantum de 10 ms, combien de temps un processus attend-il au plus ?', page: 2,
    citation: 'un processus attend au plus (n − 1)q avant d’être élu.',
    choix: [['40 ms', true], ['50 ms', false], ['10 ms', false], ['15 ms', false]],
  },
  {
    niveau: 'RAISONNEMENT', question: 'Question ambiguë ?', page: 1, citation: 'Un processus est prêt, élu ou bloqué.',
    choix: [['Discutable', true], ['Possible', false], ['Peut-être', false], ['Selon le cas', false]],
  },
  { niveau: 'RAISONNEMENT', question: 'Question inventée ?', page: 1, citation: 'Tout processus finit par rendre le processeur.', choix: [['a', true], ['b', false], ['c', false]] },
]
structured.questions = quiz.map(({ choix, ...question }) => ({
  ...question, choix: choix.map(([texte, juste]) => ({ texte, juste, explication: juste ? `« ${texte} » correspond au cours.` : `« ${texte} » est une confusion.` })),
}))
structured.exercices = [
  { titre: 'Attente au tourniquet', enonce: 'Quatre processus sont prêts et le quantum vaut 5 ms.\n1. Combien de temps un processus attend-il au plus ?', page: 2, citation: 'un processus attend au plus (n − 1)q avant d’être élu.' },
  { titre: 'Réponse incertaine', enonce: 'Calcule la somme fausse.', page: 1, citation: 'Un processus est prêt, élu ou bloqué.' },
]
structured.visuels = [
  { page: 2, citation: 'On appelle quantum la durée maximale pendant laquelle un processus garde le processeur avant d’être interrompu.', sorte: 'ORDONNANCEMENT', titre: 'Effet du quantum', observer: 'Change le quantum et regarde l’attente moyenne.' },
  { page: 1, citation: 'Un processus est prêt, élu ou bloqué.', sorte: 'SCHEMA', titre: 'États d’un processus', observer: 'Suis un processus d’un état à l’autre.' },
  { page: 1, citation: 'Tout processus finit par rendre le processeur.', sorte: 'SCHEMA', titre: 'Inventé', observer: '' },
]
/** Réponses qui sont un objet, reconnu à sa première propriété. */
const whole = {
  notions: () => ({
    notions: ['Quantum'], methode: 'Lister les processus prêts.\nCompter ceux qui passent avant.', solution: 'Un petit quantum fait changer plus souvent de processus.', indice: 'Qui passe avant lui ?',
    erreurs: 'Compter les trois processus donne 30 ms.', difficulte: 'MOYEN',
  }),
  processes: () => ({ processes: [{ name: 'P1', arrival: 0, duration: 5 }, { name: 'P2', arrival: 1, duration: 3 }, { name: 'P3', arrival: 2, duration: 1 }], quantum: 2 }),
  // « Fantôme » n'est pas dans le cours : StudyHub retire cette notion.
  nodes: () => ({
    nodes: ['prêt', 'élu', 'bloqué', 'Fantôme'],
    links: [{ from: 'prêt', label: 'reçoit le processeur', to: 'élu' }, { from: 'élu', label: 'attend le disque', to: 'bloqué' }, { from: 'bloqué', label: 'fin de la lecture', to: 'prêt' }, { from: 'bloqué', label: '', to: 'Fantôme' }],
  }),
  // Rangement : la matière puis le cours, d'après le nom du fichier.
  theme: (prompt) => ({
    theme: 'Un sujet', matiere: 0, type: /Nom : TD/.test(prompt) ? 'TD' : 'COURS',
    discipline: /Nom : .*graphes/i.test(prompt) ? 'Algorithmique des graphes' : /Nom : .*illisible/.test(prompt) ? '' : 'physique generale',
  }),
  convient: () => ({ convient: true }),
  cours: (prompt) => (/Nom : .*graphes/i.test(prompt) ? { cours: 0, titre: 'Parcours en largeur', chapitre: 'Parcours' } : { cours: 0, titre: 'Optique', chapitre: '' }),
  juste: () => ({ juste: ['Tu multiplies bien par le quantum.'], faux: ['Le nombre de processus qui passent avant lui est à revoir.'], conseil: 'Dessine l’ordre de passage.' }),
}
/** Répond à une question de QCM, sauf à celle qui est ambiguë. */
const choose = (prompt) => {
  const [, text, choices] = /^Question \([^)]*\) : (.*)\n((?:[A-E]\. .*\n?)+)/m.exec(prompt)
  const right = quiz.find((q) => q.question === text)?.choix.filter(([, juste]) => juste).map(([texte]) => texte) ?? []
  const letters = [...choices.matchAll(/^([A-E])\. (.*)$/gm)].filter(([, , c]) => right.includes(c)).map(([, letter]) => letter)
  return `Je vérifie chaque choix.\nRÉPONSE : ${text.includes('ambiguë') || !letters.length ? 'AUCUNE' : letters.join(', ')}`
}
/** Résout un exercice. Celui dont la somme est fausse n'a jamais deux fois la même réponse. */
let sums = 0
const solve = (prompt) =>
  prompt.includes('<solution>') ? 'Je refais le calcul : 15 ms.\nVERDICT : JUSTE'
  : prompt.includes('<reponse>') ? 'Question 1 : la réponse diffère de la correction.'
  : prompt.includes('Quatre processus') ? '1. **Trois** processus passent avant lui : 3 × 5 = 15 ms.\n\nEn résumé :\n1. 15 ms'
  : prompt.includes('somme fausse') ? `La somme vaut ${++sums}.`
  : 'Deux processus passent avant lui, donc 2 × 10 = 20 ms.\n\nEn résumé :\n1. 20 ms'
const compare = (prompt) => {
  const [premiere, seconde] = ['premiere', 'seconde'].map((tag) => new RegExp(`<${tag}>([^]*?)</${tag}>`).exec(prompt)[1])
  return [{ question: '1', premiere, seconde, identiques: premiere === seconde }]
}
/** Vecteurs proches pour deux textes qui partagent des mots, avec un socle commun comme un vrai modèle. */
function vector(text) {
  const words = text.replace(/^Instruct:[^]*?Query:/, '').toLowerCase().match(/\p{L}{4,}/gu) ?? []
  const counts = Array(1024).fill(0)
  for (const word of words) counts[1 + ([...word].reduce((hash, c) => (hash * 31 + c.codePointAt(0)) % 1023, 7))]++
  const length = Math.hypot(...counts) || 1
  return counts.map((value, i) => (i === 0 ? 0.4 : (0.917 * value) / length))
}
const received = []
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

createServer(async (request, response) => {
  let body = ''
  for await (const part of request) body += part
  const input = body ? JSON.parse(body) : {}
  const json = (value) => response.setHeader('Content-Type', 'application/json').end(JSON.stringify(value))

  // Faux fournisseur en ligne. Il refuse la clé « mauvaise » et renvoie ce qu'il a reçu sur demande.
  if (request.url === '/recu') return json(received)
  if (request.url.startsWith('/v1/')) {
    if (request.headers.authorization !== 'Bearer cle-de-test') return response.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":{"message":"Invalid key"}}')
    if (request.url === '/v1/models') return json({ data: [{ id: 'grand-modele' }, { id: 'petit-modele' }] })
    received.push(input)
    response.setHeader('Content-Type', 'text/event-stream')
    const piece = (value) => response.write(`data: ${JSON.stringify(value)}\n\n`)
    for (const content of input.messages.at(-1).content.includes('<source')
      ? ['Le **quantum** est la durée maximale ', 'pendant laquelle un processus garde le processeur [S1].']
      : ['Réponse du ', 'modèle en ligne.']) {
      await wait(400)
      piece({ choices: [{ index: 0, delta: { content } }] })
    }
    piece({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
    piece({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 40 } })
    response.write('data: [DONE]\n\n')
    return response.end()
  }

  if (request.url === '/api/version') return json({ version: '0.0.0-test' })
  if (request.url === '/api/tags') return json({ models })
  if (request.url === '/api/ps') return json({ models: [{ name: 'qwen3:8b', size: 6e9, size_vram: 6e9, context_length: 8192 }] })
  if (request.url === '/api/show') return json({ capabilities: input.model === 'qwen3:8b' ? ['completion', 'thinking'] : ['completion'] })
  if (request.url === '/api/generate') return json({ done: true })
  if (request.url === '/api/embed') return json({ model: input.model, embeddings: input.input.map(vector) })
  if (request.url !== '/api/chat') return response.writeHead(404).end()

  const question = input.messages.at(-1).content
  let closed = false
  response.on('close', () => (closed = true))
  response.setHeader('Content-Type', 'application/x-ndjson')
  const line = (message, end = {}) =>
    response.write(`${JSON.stringify({ model: input.model, created_at: '2026-01-01T00:00:00Z', message: { role: 'assistant', content: '', ...message }, done: false, ...end })}\n`)
  const finish = () => {
    line({}, { done: true, done_reason: 'stop', total_duration: 2e9, load_duration: 5e8, prompt_eval_count: 20, prompt_eval_duration: 1e8, eval_count: 60, eval_duration: 1.5e9 })
    response.end()
  }

  // Contenu structuré : StudyHub doit refuser ce qui cite un passage inventé.
  const list = Object.keys(input.format?.properties ?? {})[0]
  if (list) {
    await wait(list === 'elements' ? 400 : 1500)
    line({ content: JSON.stringify(whole[list]?.(question) ?? { [list]: structured[list] ?? compare(question) }) })
    return finish()
  }

  if (/^Question \(/m.test(question) || question.includes('<enonce>')) {
    await wait(300)
    line({ content: question.includes('<enonce>') ? solve(question) : choose(question) })
    return finish()
  }

  // Réponse d'après des passages, avec une référence inventée que StudyHub doit retirer.
  if (question.startsWith('<source')) {
    for (const content of ['Le **quantum** est la durée maximale ', 'pendant laquelle un processus garde le processeur [S1]. ', 'Avec un quantum q, il attend au plus (n − 1)q [S1][S9].']) {
      line({ content })
      await wait(300)
    }
    return finish()
  }

  if (input.think) for (let i = 0; i < 5 && !closed; i++, await wait(100)) line({ thinking: 'Je réfléchis. ' })
  // « longue » dans la question : une réponse assez lente pour avoir le temps de l'arrêter.
  const parts = question.includes('longue') ? Array(300).fill('encore ') : answer.match(/[\s\S]{1,12}/g)
  for (const content of parts) {
    if (closed) return console.log('Génération interrompue')
    line({ content })
    await wait(question.includes('longue') ? 100 : 15)
  }
  finish()
}).listen(11435, '0.0.0.0')
