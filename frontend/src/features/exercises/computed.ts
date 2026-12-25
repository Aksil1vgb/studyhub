import type { AutomatonConfig, GraphConfig } from '../../lib/types'
import { alphabet, determinize, EMPTY, isDeterministic } from '../visuals/engine/automaton'
import { explore, type Algorithm } from '../visuals/engine/graph'
import { replacePages, type Replacement } from '../visuals/engine/paging'
import { schedule, type Policy } from '../visuals/engine/scheduling'
import { translate, type Segment } from '../visuals/engine/segmentation'
import type { ExerciseInput } from './exercises'

/** Nombre entre 0 et 1, 1 exclu. Donné par les tests pour obtenir toujours le même exercice. */
type Random = () => number
type Automaton = Omit<AutomatonConfig, 'kind'>
type Graph = Omit<GraphConfig, 'kind'>

const between = (random: Random, min: number, max: number) => min + Math.floor(random() * (max - min + 1))
const pick = <T,>(random: Random, values: readonly T[]) => values[Math.floor(random() * values.length)] as T
const shuffle = <T,>(random: Random, values: T[]) => values.map((value) => ({ value, key: random() })).sort((a, b) => a.key - b.key).map(({ value }) => value)
const lines = (...parts: (string | string[])[]) => parts.flat().join('\n')
const decimal = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

/** Recommence jusqu'à un exemple intéressant : un tirage sans surprise n'apprend rien. */
function until<T>(draw: () => T, interesting: (value: T) => boolean): T {
  for (let tries = 0; tries < 500; tries++) {
    const value = draw()
    if (interesting(value)) return value
  }
  throw new Error('Aucun exemple trouvé. Réessaie.')
}

// --- Graphes

/** Graphe connexe. Orienté, tout sommet est accessible depuis A. Les poids sont tous différents. */
export function randomGraph(random: Random, size: number, extra: number, { directed = false, weighted = false } = {}): Graph {
  const nodes = [...'ABCDEFGH'].slice(0, size)
  const weights = shuffle(random, Array.from({ length: 15 }, (_, i) => i + 1))
  const edges: Graph['edges'] = []
  const linked = (a: string, b: string) => edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a))
  const link = (from: string, to: string) => edges.push({ from, to, weight: weighted ? (weights[edges.length] ?? 1) : null })
  nodes.slice(1).forEach((node, i) => link(pick(random, nodes.slice(0, i + 1)), node))
  while (edges.length < size - 1 + extra) {
    const [from, to] = [pick(random, nodes), pick(random, nodes)]
    if (from !== to && !linked(from, to)) link(from, to)
  }
  return { nodes, directed, edges: edges.toSorted((a, b) => (a.from + a.to).localeCompare(b.from + b.to)) }
}

const describe = ({ nodes, directed, edges }: Graph) => {
  const [one, many, sign] = directed ? ['arc', 'Arcs', ' → '] : ['arête', 'Arêtes', ' – ']
  return [
    `Un graphe ${directed ? 'orienté' : 'non orienté'} a ${nodes.length} sommets : ${nodes.join(', ')}.`,
    `${many}${edges.some((e) => e.weight !== null) ? `, avec le poids de chaque ${one}` : ''} :`,
    ...edges.map((e) => `- ${e.from}${sign}${e.to}${e.weight === null ? '' : ` : ${e.weight}`}`),
  ]
}
const numbered = (texts: string[]) => texts.map((text, i) => `${i + 1}. ${text}`)

function traversal(algorithm: 'bfs' | 'dfs') {
  const wide = algorithm === 'bfs'
  return (random: Random): ExerciseInput => {
    const other = wide ? 'dfs' : 'bfs'
    const order = (graph: Graph, a: Algorithm) => explore(graph, a, 'A').at(-1)?.done ?? []
    const graph = until(() => randomGraph(random, 7, 3), (g) => order(g, algorithm).join() !== order(g, other).join() && order(g, algorithm).join() !== g.nodes.join())
    const steps = explore(graph, algorithm, 'A')
    return {
      title: wide ? 'Parcours en largeur' : 'Parcours en profondeur',
      statement: lines(describe(graph), '', `Fais le parcours en ${wide ? 'largeur' : 'profondeur'} depuis A. Quand plusieurs voisins sont possibles, prends-les dans l’ordre alphabétique.`, 'Dans quel ordre les sommets sont-ils visités ?'),
      difficulty: 'EASY',
      notions: [wide ? 'Parcours en largeur' : 'Parcours en profondeur'],
      hint: wide ? 'Tiens la file à jour : un sommet y entre une seule fois, dès qu’il est vu.' : 'Avance tant qu’il reste un voisin jamais vu. Reviens en arrière seulement quand il n’y en a plus.',
      method: wide
        ? lines(['1. Mets le départ dans la file.', '2. Sors le premier sommet de la file : il est visité.', '3. Fais entrer ses voisins jamais vus, dans l’ordre alphabétique.', '4. Recommence jusqu’à ce que la file soit vide.'])
        : lines(['1. Visite le sommet.', '2. Va au premier voisin jamais vu, dans l’ordre alphabétique, et recommence.', '3. S’il n’y en a plus, reviens au sommet précédent.']),
      solution: lines(numbered(steps.map((s) => (wide ? `${s.text} File : ${s.waiting.join(', ') || 'vide'}.` : s.text))), '', `Ordre de visite : ${order(graph, algorithm).join(', ')}.`),
      mistakes: wide
        ? 'Faire entrer un sommet deux fois dans la file, parce qu’on le marque à la sortie et non à l’entrée.'
        : `Visiter tous les voisins d’un sommet avant d’avancer : c’est le parcours en largeur, qui donne ici ${order(graph, other).join(', ')}.`,
    }
  }
}

function shortest(random: Random): ExerciseInput {
  const last = (g: Graph) => explore(g, 'dijkstra', 'A').at(-1)
  /** Une distance baisse après avoir été trouvée : c'est ce qui rend l'algorithme utile. */
  const improves = (g: Graph) => {
    const first = new Map<string, number>()
    return explore(g, 'dijkstra', 'A').some(({ distances = {} }) => Object.entries(distances).some(([n, d]) => {
      const known = first.get(n)
      if (known === undefined) first.set(n, d)
      return known !== undefined && d < known
    }))
  }
  const graph = until(() => randomGraph(random, 6, 5, { directed: true, weighted: true }), improves)
  const steps = explore(graph, 'dijkstra', 'A')
  const distances = last(graph)?.distances ?? {}
  const kept = last(graph)?.edges ?? []
  const path = (node: string): string[] => {
    const edge = kept.map((rank) => graph.edges[rank]).find((e) => e?.to === node)
    return edge ? [...path(edge.from), node] : [node]
  }
  const target = graph.nodes.slice(1).reduce((far, n) => ((distances[n] ?? 0) > (distances[far] ?? 0) ? n : far))
  return {
    title: 'Plus courts chemins avec Dijkstra',
    statement: lines(describe(graph), '', 'Applique l’algorithme de Dijkstra depuis A.', '1. Quelle est la distance de A à chaque sommet ?', `2. Donne un plus court chemin de A à ${target}.`),
    difficulty: 'MEDIUM',
    notions: ['Algorithme de Dijkstra', 'Plus court chemin'],
    hint: 'À chaque étape, prends le sommet non traité dont la distance est la plus petite. Sa distance ne changera plus.',
    method: lines(['1. A est à distance 0, les autres à l’infini.', '2. Choisis le sommet non traité le plus proche.', '3. Pour chacun de ses arcs, garde la nouvelle distance si elle est plus petite.', '4. Recommence jusqu’à avoir traité tous les sommets.']),
    solution: lines(numbered(steps.map((s) => s.text)), '', 'Distances depuis A :', graph.nodes.map((n) => `- ${n} : ${distances[n]}`), '', `Un plus court chemin de A à ${target} : ${path(target).join(' → ')}, de longueur ${distances[target]}. Un autre chemin de même longueur est juste aussi.`),
    mistakes: 'Garder la première distance trouvée. Tant qu’un sommet n’est pas traité, un chemin plus court peut encore apparaître.',
  }
}

function spanning(random: Random): ExerciseInput {
  // Au moins une arête refusée avant la fin : sinon, prendre les plus légères suffirait.
  const refused = (g: Graph) => explore(g, 'kruskal', 'A').findIndex((s) => s.text.includes('cycle'))
  const complete = (g: Graph) => explore(g, 'kruskal', 'A').findIndex((s) => s.edges.length === g.nodes.length - 1)
  const graph = until(() => randomGraph(random, 6, 4, { weighted: true }), (g) => refused(g) > 0 && refused(g) < complete(g))
  const steps = explore(graph, 'kruskal', 'A').slice(0, complete(graph) + 1)
  const kept = (steps.at(-1)?.edges ?? []).flatMap((rank) => graph.edges[rank] ?? [])
  return {
    title: 'Arbre couvrant minimal avec Kruskal',
    statement: lines(describe(graph), '', 'Construis un arbre couvrant de poids minimal avec l’algorithme de Kruskal.', 'Quelles arêtes gardes-tu, et quel est le poids total ?'),
    difficulty: 'MEDIUM',
    notions: ['Algorithme de Kruskal', 'Arbre couvrant'],
    hint: 'Trie d’abord les arêtes par poids croissant.',
    method: lines(['1. Trie les arêtes par poids croissant.', '2. Garde une arête si ses deux extrémités ne sont pas encore reliées. Sinon, elle fermerait un cycle.', `3. Arrête-toi à ${graph.nodes.length - 1} arêtes, une de moins que le nombre de sommets.`]),
    solution: lines(numbered(steps.map((s) => s.text)), '', `L’arbre a ${kept.length} arêtes : ${kept.map((e) => `${e.from}–${e.to}`).join(', ')}.`, `Poids total : ${kept.map((e) => e.weight).join(' + ')} = ${kept.reduce((sum, e) => sum + (e.weight ?? 0), 0)}.`),
    mistakes: 'Refuser une arête parce que ses deux sommets sont déjà atteints : s’ils sont dans deux groupes séparés, elle ne ferme aucun cycle.',
  }
}

// --- Systèmes d'exploitation

const policyNames: Record<Policy, string> = { FCFS: 'premier arrivé, premier servi (FCFS)', SJF: 'plus court d’abord, sans interruption (SJF)', SRTF: 'plus court temps restant, avec interruption (SRTF)', RR: 'tourniquet (Round Robin)' }
const policyRules: Record<Policy, string> = {
  FCFS: 'Chaque processus garde le processeur jusqu’à la fin.',
  SJF: 'À durée égale, le premier arrivé passe.',
  SRTF: 'À temps restant égal, le premier arrivé passe.',
  RR: 'Un processus qui arrive à l’instant où un autre est interrompu passe devant lui dans la file.',
}

function scheduling(random: Random): ExerciseInput {
  const policy = pick(random, ['FCFS', 'SJF', 'SRTF', 'RR', 'RR'] as const)
  const config = until(
    () => {
      const arrivals = shuffle(random, [1, 2, 3, 4, 5, 6]).slice(0, 3).sort((a, b) => a - b)
      return { quantum: between(random, 2, 3), processes: [0, ...arrivals].map((arrival, i) => ({ name: `P${i + 1}`, arrival, duration: between(random, 2, 7) })) }
    },
    // Le processeur ne s'arrête jamais, et la règle change quelque chose par rapport à l'ordre d'arrivée.
    (c) => {
      const { slices, rows } = schedule(c, policy)
      const same = rows.map((r) => r.end).join() === schedule(c, 'FCFS').rows.map((r) => r.end).join()
      return slices.every((s) => s.name) && (policy === 'FCFS' || !same) && slices.length <= 14
    },
  )
  const { slices, rows, meanWaiting } = schedule(config, policy)
  const total = rows.reduce((sum, r) => sum + r.waiting, 0)
  return {
    title: `Ordonnancement ${policy === 'RR' ? 'tourniquet' : policy}`,
    statement: lines(
      'Quatre processus demandent le processeur, sans aucune entrée-sortie :',
      config.processes.map((p) => `- ${p.name} : arrivée à ${p.arrival} ms, durée ${p.duration} ms`),
      '',
      `L’ordonnancement est ${policyNames[policy]}${policy === 'RR' ? `, avec un quantum de ${config.quantum} ms` : ''}. ${policyRules[policy]} Le temps de changement de contexte est négligé.`,
      '1. Donne l’occupation du processeur au cours du temps.',
      '2. Quel est le temps d’attente moyen ?',
    ),
    difficulty: policy === 'FCFS' ? 'EASY' : 'MEDIUM',
    notions: ['Ordonnancement', policy === 'RR' ? 'Tourniquet' : policy],
    hint: 'Trace une frise du temps, et écris au-dessus la liste des processus prêts à chaque changement.',
    method: lines(['1. À chaque fois que le processeur se libère, liste les processus prêts et applique la règle.', '2. Note la date de fin de chaque processus.', '3. Temps d’attente = fin − arrivée − durée.', '4. Fais la moyenne.']),
    solution: lines(
      'Occupation du processeur :',
      slices.map((s) => `- de ${s.start} à ${s.end} : ${s.name}`),
      '',
      'Temps d’attente, fin − arrivée − durée :',
      rows.map((r) => `- ${r.name} : ${r.end} − ${r.arrival} − ${r.duration} = ${r.waiting} ms`),
      '',
      `Attente moyenne : ${total} ÷ ${rows.length} = ${decimal(meanWaiting)} ms.`,
    ),
    mistakes: 'Oublier de retirer la date d’arrivée : un processus n’attend pas avant d’exister.',
  }
}

const replacementNames: Record<Replacement, string> = { FIFO: 'FIFO : la page chargée depuis le plus longtemps sort', LRU: 'LRU : la page qui n’a pas servi depuis le plus longtemps sort', OPT: 'optimal : la page qui servira le plus tard, ou plus jamais, sort' }

function paging(random: Random): ExerciseInput {
  const policy = pick(random, ['FIFO', 'LRU', 'LRU', 'OPT'] as const)
  const faults = (references: number[], p: Replacement) => replacePages(references, 3, p).filter((s) => s.fault).length
  const references = until(
    () => Array.from({ length: 12 }, () => between(random, 1, 5)),
    (r) => r.every((page, i) => page !== r[i - 1]) && new Set(r).size === 5 && new Set(['FIFO', 'LRU', 'OPT'].map((p) => faults(r, p as Replacement))).size === 3,
  )
  const steps = replacePages(references, 3, policy)
  return {
    title: `Remplacement de pages, ${policy === 'OPT' ? 'optimal' : policy}`,
    statement: lines('Un processus dispose de 3 cadres, vides au départ. Il demande ces pages, dans cet ordre :', references.join(', '), '', `L’algorithme de remplacement est ${replacementNames[policy]}.`, 'Quelles demandes provoquent un défaut de page, et combien y en a-t-il en tout ?'),
    difficulty: 'MEDIUM',
    notions: ['Pagination', policy === 'OPT' ? 'Remplacement optimal' : policy],
    hint: 'Fais un tableau avec une colonne par demande et le contenu des 3 cadres. Les premiers chargements sont aussi des défauts.',
    method: lines(['1. Si la page est déjà dans un cadre, il n’y a pas de défaut.', '2. Sinon, c’est un défaut. S’il reste un cadre vide, elle s’y place.', '3. S’il n’y en a plus, applique la règle pour choisir la page qui sort.']),
    solution: lines(
      steps.map(({ page, fault, evicted, frames }, i) => `${i + 1}. Page ${page} : ${fault ? `défaut${evicted === null ? '' : `, ${evicted} sort`}` : 'déjà présente'}. Cadres : ${frames.map((f) => f ?? 'vide').join(', ')}.`),
      '',
      `Défauts de page : ${faults(references, policy)}, aux demandes ${steps.flatMap((s, i) => (s.fault ? [i + 1] : [])).join(', ')}.`,
      policy === 'OPT' ? 'Si deux pages ne servent plus jamais, tu peux faire sortir l’une ou l’autre : le nombre de défauts ne change pas.' : [],
    ),
    mistakes: policy === 'LRU' ? 'Confondre LRU et FIFO : avec LRU, une page qui vient de servir redevient récente, même sans défaut.' : policy === 'FIFO' ? 'Rajeunir une page quand elle sert à nouveau : avec FIFO, seule sa date de chargement compte.' : 'Regarder le passé : l’algorithme optimal regarde les demandes à venir.',
  }
}

function segmentation(random: Random): ExerciseInput {
  let free = between(random, 2, 9) * 100
  const segments: Segment[] = shuffle(random, ['Code', 'Données', 'Pile', 'Tas']).map((name) => {
    const segment = { name, base: free, limit: between(random, 2, 12) * 50 }
    free += segment.limit + between(random, 0, 6) * 50
    return segment
  })
  const table = shuffle(random, segments)
  // Une adresse valide, une qui dépasse de loin et une qui vaut exactement la limite.
  const [a, b, c] = shuffle(random, [0, 1, 2, 3]) as [number, number, number, number]
  const limit = (rank: number) => table[rank]?.limit ?? 0
  const asked = shuffle(random, [[a, between(random, 1, limit(a) - 1)], [b, limit(b) + between(random, 10, 90)], [c, limit(c)]] as [number, number][])
  return {
    title: 'Traduction d’adresses par segmentation',
    statement: lines('Voici la table des segments d’un processus :', table.map((s, i) => `- segment ${i}, ${s.name} : base ${s.base}, limite ${s.limit}`), '', 'Traduis ces adresses logiques (segment, décalage) en adresses physiques, ou dis pourquoi c’est impossible :', asked.map(([s, offset]) => `- (${s}, ${offset})`)),
    difficulty: 'EASY',
    notions: ['Segmentation', 'Adresse physique'],
    hint: 'Avant d’additionner, compare le décalage à la limite du segment.',
    method: lines(['1. Trouve la ligne du segment dans la table.', '2. Vérifie que le décalage est strictement plus petit que la limite.', '3. Si oui, adresse physique = base + décalage. Sinon, le système signale une erreur d’adressage.']),
    solution: lines(asked.flatMap(([rank, offset]) => {
      const segment = table[rank]
      if (!segment) return []
      const address = translate(segment, offset)
      return [address === null ? `- (${rank}, ${offset}) : ${offset} ≥ ${segment.limit}, donc erreur d’adressage.` : `- (${rank}, ${offset}) : ${offset} < ${segment.limit}, donc ${segment.base} + ${offset} = ${address}.`]
    })),
    mistakes: 'Accepter un décalage égal à la limite : les décalages valides vont de 0 à la limite moins 1.',
  }
}

// --- Automates

function automaton(random: Random): Automaton {
  const states = ['q0', 'q1', 'q2']
  const transitions = states.flatMap((from) => ['a', 'b'].flatMap((symbol) => states.filter(() => random() < 0.4).map((to) => ({ from, symbol, to }))))
  return { states, initial: ['q0'], accepting: [pick(random, ['q1', 'q2'])], transitions }
}

function subsets(random: Random): ExerciseInput {
  const nfa = until(() => automaton(random), (a) => {
    const rows = determinize(a)?.rows ?? []
    const used = new Set(rows.flatMap((r) => r.name.match(/q\d/g) ?? []))
    return !isDeterministic(a) && alphabet(a).length === 2 && rows.length >= 4 && rows.length <= 6 && used.size === 3 && rows.some((r) => r.accepting) && rows.some((r) => !r.accepting)
  })
  const rows = determinize(nfa)?.rows ?? []
  const symbols = alphabet(nfa)
  const goes = nfa.states.flatMap((from) => symbols.map((symbol) => ({ from, symbol, to: nfa.transitions.filter((t) => t.from === from && t.symbol === symbol).map((t) => t.to) })))
  const stuck = rows.some((r) => r.to.includes(EMPTY))
  return {
    title: 'Déterminisation d’un automate',
    statement: lines(
      `Un automate non déterministe lit les lettres ${symbols.join(' et ')}. Ses états sont ${nfa.states.join(', ')}. L’état initial est q0, l’état final est ${nfa.accepting.join()}. Ses transitions :`,
      goes.map(({ from, symbol, to }) => `- depuis ${from}, en lisant ${symbol} : ${to.length ? to.join(' ou ') : 'aucune'}`),
      '',
      'Construis l’automate déterministe équivalent par la méthode des sous-ensembles.',
      '1. Donne ses états accessibles, sans compter l’ensemble vide, et ses transitions.',
      '2. Lesquels sont finaux ?',
    ),
    difficulty: 'HARD',
    notions: ['Automate non déterministe', 'Déterminisation'],
    hint: 'Pars de {q0}. Pour chaque lettre, réunis tous les états atteints depuis au moins un état de l’ensemble.',
    method: lines(['1. L’état de départ est l’ensemble des états initiaux.', '2. Pour chaque ensemble et chaque lettre, réunis les états atteints.', '3. Si l’ensemble obtenu est nouveau, ajoute une ligne au tableau.', '4. Un ensemble est final s’il contient un état final.']),
    solution: lines(
      numbered(rows.map((r) => `${r.name} : ${symbols.map((s, i) => `en lisant ${s}, ${r.to[i]}`).join(' ; ')}.`)),
      '',
      `L’automate a ${rows.length} états accessibles : ${rows.map((r) => r.name).join(', ')}.${stuck ? ` ${EMPTY} veut dire que la lecture est bloquée : le mot est refusé.` : ''}`,
      `États finaux : ${rows.filter((r) => r.accepting).map((r) => r.name).join(', ')}, car ils contiennent ${nfa.accepting.join()}.`,
    ),
    mistakes: 'Lister les 8 sous-ensembles possibles : seuls ceux que l’on atteint depuis le départ servent.',
  }
}

/** Exercices tirés au hasard et corrigés par les calculs des visuels, sans aucun modèle. */
export const computedKinds: { value: string; label: string; group: string; make: (random: Random) => ExerciseInput }[] = [
  { value: 'bfs', group: 'Graphes', label: 'Parcours en largeur', make: traversal('bfs') },
  { value: 'dfs', group: 'Graphes', label: 'Parcours en profondeur', make: traversal('dfs') },
  { value: 'dijkstra', group: 'Graphes', label: 'Plus courts chemins (Dijkstra)', make: shortest },
  { value: 'kruskal', group: 'Graphes', label: 'Arbre couvrant minimal (Kruskal)', make: spanning },
  { value: 'scheduling', group: 'Systèmes d’exploitation', label: 'Ordonnancement de processus', make: scheduling },
  { value: 'paging', group: 'Systèmes d’exploitation', label: 'Remplacement de pages', make: paging },
  { value: 'segmentation', group: 'Systèmes d’exploitation', label: 'Traduction d’adresses par segmentation', make: segmentation },
  { value: 'subsets', group: 'Automates', label: 'Déterminisation d’un automate', make: subsets },
]
