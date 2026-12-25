import type { GraphConfig } from '../../../lib/types'

type Graph = Omit<GraphConfig, 'kind'>

export interface GraphStep {
  /** Ce qui vient de se passer, en une phrase. */
  text: string
  current: string | null
  /** Sommets traités, dans l'ordre. */
  done: string[]
  /** File, pile ou sommets en attente. */
  waiting: string[]
  /** Arêtes retenues, par leur rang. */
  edges: number[]
  /** Arête examinée. */
  edge?: number
  distances?: Record<string, number>
}

interface Neighbour {
  node: string
  edge: number
  weight: number
}

/** Voisins dans l'ordre de la liste des sommets : c'est ce qui départage deux choix possibles. */
function neighbours({ nodes, directed, edges }: Graph, node: string): Neighbour[] {
  return edges
    .flatMap(({ from, to, weight }, edge): Neighbour[] => {
      if (from === node) return [{ node: to, edge, weight: weight ?? 1 }]
      return !directed && to === node ? [{ node: from, edge, weight: weight ?? 1 }] : []
    })
    .sort((a, b) => nodes.indexOf(a.node) - nodes.indexOf(b.node))
}

const list = (nodes: string[]) => (nodes.length ? nodes.join(', ') : 'vide')

export function breadthFirst(graph: Graph, start: string): GraphStep[] {
  const seen = new Set([start])
  const queue = [start]
  const done: string[] = []
  const edges: number[] = []
  const steps: GraphStep[] = [{ text: `${start} entre dans la file.`, current: null, done: [], waiting: [start], edges: [] }]
  for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
    const added: string[] = []
    for (const next of neighbours(graph, node)) {
      if (seen.has(next.node)) continue
      seen.add(next.node)
      queue.push(next.node)
      added.push(next.node)
      edges.push(next.edge)
    }
    done.push(node)
    steps.push({
      text: `${node} sort de la file. ${added.length ? `Ses voisins jamais vus y entrent : ${list(added)}.` : 'Il n’a aucun voisin jamais vu.'}`,
      current: node, done: [...done], waiting: [...queue], edges: [...edges],
    })
  }
  return steps
}

export function depthFirst(graph: Graph, start: string): GraphStep[] {
  const seen = new Set<string>()
  const done: string[] = []
  const edges: number[] = []
  const path: string[] = []
  const steps: GraphStep[] = []
  const visit = (node: string) => {
    seen.add(node)
    done.push(node)
    path.push(node)
    steps.push({ text: `On visite ${node}, puis on continue par son premier voisin jamais vu.`, current: node, done: [...done], waiting: [...path], edges: [...edges] })
    for (const next of neighbours(graph, node)) {
      if (seen.has(next.node)) continue
      edges.push(next.edge)
      visit(next.node)
      steps.push({ text: `Rien de nouveau depuis ${next.node} : on revient à ${node}.`, current: node, done: [...done], waiting: [...path], edges: [...edges] })
    }
    path.pop()
  }
  visit(start)
  steps.push({ text: `Tous les sommets accessibles depuis ${start} sont visités.`, current: null, done: [...done], waiting: [], edges: [...edges] })
  return steps
}

export function dijkstra(graph: Graph, start: string): GraphStep[] {
  const distances: Record<string, number> = { [start]: 0 }
  const via: Record<string, number> = {}
  const done: string[] = []
  const waiting = () => graph.nodes.filter((n) => n in distances && !done.includes(n))
  const kept = () => Object.values(via)
  const steps: GraphStep[] = [{ text: `${start} est à distance 0. Les autres distances sont encore infinies.`, current: null, done: [], waiting: [start], edges: [], distances: { ...distances } }]
  for (;;) {
    const node = waiting().reduce<string | null>((best, n) => (best === null || (distances[n] ?? 0) < (distances[best] ?? 0) ? n : best), null)
    if (node === null) return steps
    const base = distances[node] ?? 0
    done.push(node)
    const changes: string[] = []
    for (const next of neighbours(graph, node)) {
      const length = base + next.weight
      if (done.includes(next.node) || length >= (distances[next.node] ?? Infinity)) continue
      changes.push(`${next.node} passe à ${base} + ${next.weight} = ${length}`)
      distances[next.node] = length
      via[next.node] = next.edge
    }
    steps.push({
      text: `${node} est le plus proche : sa distance ${base} est définitive. ${changes.length ? `${changes.join(', ')}.` : 'Aucune distance ne diminue.'}`,
      current: node, done: [...done], waiting: waiting(), edges: kept(), distances: { ...distances },
    })
  }
}

export function kruskal({ nodes, edges }: Graph): GraphStep[] {
  const group = new Map(nodes.map((n) => [n, n]))
  const kept: number[] = []
  let total = 0
  const reached = () => nodes.filter((n) => kept.some((rank) => edges[rank]?.from === n || edges[rank]?.to === n))
  const steps: GraphStep[] = [{ text: 'On prend les arêtes de la plus légère à la plus lourde.', current: null, done: [], waiting: [], edges: [] }]
  const order = edges.map((edge, rank) => ({ ...edge, rank })).sort((a, b) => (a.weight ?? 1) - (b.weight ?? 1))
  for (const { from, to, weight, rank } of order) {
    const [a, b] = [group.get(from), group.get(to)]
    const useful = a !== b
    if (useful) {
      for (const [node, g] of group) if (g === b) group.set(node, a ?? node)
      kept.push(rank)
      total += weight ?? 1
    }
    steps.push({
      text: useful ? `${from}–${to} (${weight ?? 1}) relie deux groupes : on la garde. Total : ${total}.` : `${from}–${to} (${weight ?? 1}) fermerait un cycle : on la refuse.`,
      current: null, done: reached(), waiting: [], edges: [...kept], edge: rank,
    })
  }
  return steps
}

export type Algorithm = 'bfs' | 'dfs' | 'dijkstra' | 'kruskal'

export const algorithms: { value: Algorithm; label: string }[] = [
  { value: 'bfs', label: 'Parcours en largeur' },
  { value: 'dfs', label: 'Parcours en profondeur' },
  { value: 'dijkstra', label: 'Plus courts chemins (Dijkstra)' },
  { value: 'kruskal', label: 'Arbre couvrant minimal (Kruskal)' },
]

/** Pourquoi un algorithme ne s'applique pas à ce graphe, ou nul. */
export function refusal({ directed, edges }: Graph, algorithm: Algorithm): string | null {
  if (algorithm === 'dijkstra' && edges.some((e) => (e.weight ?? 1) < 0)) return 'Dijkstra demande des poids positifs : avec un poids négatif, une distance déclarée définitive pourrait encore diminuer.'
  if (algorithm === 'kruskal' && directed) return 'Kruskal s’applique à un graphe non orienté.'
  return null
}

export function explore(graph: Graph, algorithm: Algorithm, start: string): GraphStep[] {
  if (algorithm === 'bfs') return breadthFirst(graph, start)
  if (algorithm === 'dfs') return depthFirst(graph, start)
  return algorithm === 'dijkstra' ? dijkstra(graph, start) : kruskal(graph)
}
