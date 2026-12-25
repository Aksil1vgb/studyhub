import type { GrammarConfig } from '../../../lib/types'

/** Nœud d'un arbre de dérivation. `children` est nul tant que la variable n'est pas remplacée. */
export interface Tree {
  symbol: string
  children: Tree[] | null
}

export const isVariable = (symbol: string) => /^[A-Z]$/.test(symbol)
export const EPSILON = 'ε'

const leaves = (tree: Tree): Tree[] => (tree.children ? tree.children.flatMap(leaves) : [tree])

/** Mot en cours : variables et lettres, sans ε. */
export const form = (tree: Tree) => leaves(tree).map((l) => l.symbol).filter((s) => s !== EPSILON)

/** Remplace la variable la plus à gauche. */
export function expand(tree: Tree, right: string): Tree {
  let found = false
  const visit = (node: Tree): Tree => {
    if (found) return node
    if (node.children) return { ...node, children: node.children.map(visit) }
    if (!isVariable(node.symbol)) return node
    found = true
    return { ...node, children: (right ? [...right] : [EPSILON]).map((symbol) => ({ symbol, children: null })) }
  }
  return visit(tree)
}

/**
 * Règles à appliquer pour obtenir ce mot par une dérivation à gauche, ou nul s'il n'est pas engendré. Cherche, du plus
 * simple au plus profond, quelle variable engendre quel morceau du mot.
 */
export function derive({ start, rules }: Pick<GrammarConfig, 'start' | 'rules'>, word: string): string[] | null {
  const letters = [...word]
  type Choice = { right: string; cuts: number[] }
  const known = new Map<string, Choice>()
  const key = (symbol: string, i: number, j: number) => `${symbol} ${i} ${j}`

  /** Fins des morceaux de chaque signe de `right` pour couvrir i à j, ou nul. */
  const split = (right: string[], i: number, j: number): number[] | null => {
    const [first, ...rest] = right
    if (first === undefined) return i === j ? [] : null
    for (let k = i; k <= j; k++) {
      const fits = isVariable(first) ? known.has(key(first, i, k)) : k === i + 1 && letters[i] === first
      const tail = fits ? split(rest, k, j) : null
      if (tail) return [k, ...tail]
    }
    return null
  }

  for (let grows = true; grows; ) {
    const found: [string, Choice][] = []
    for (let i = 0; i <= letters.length; i++)
      for (let j = i; j <= letters.length; j++)
        for (const { left, right } of rules) {
          const cuts = known.has(key(left, i, j)) ? null : split([...right], i, j)
          if (cuts) found.push([key(left, i, j), { right, cuts }])
        }
    // Ajoutés ensemble : un morceau ne s'appuie que sur des morceaux trouvés avant lui, donc l'arbre se termine.
    for (const [place, choice] of found) if (!known.has(place)) known.set(place, choice)
    grows = found.length > 0
  }

  const applied: string[] = []
  const follow = (symbol: string, i: number, j: number) => {
    const choice = known.get(key(symbol, i, j))
    if (!choice) return
    applied.push(choice.right)
    let from = i
    ;[...choice.right].forEach((s, rank) => {
      const to = choice.cuts[rank] ?? from
      if (isVariable(s)) follow(s, from, to)
      from = to
    })
  }
  if (!known.has(key(start, 0, letters.length))) return null
  follow(start, 0, letters.length)
  return applied
}
