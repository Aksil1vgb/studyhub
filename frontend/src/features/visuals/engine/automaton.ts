import type { AutomatonConfig } from '../../../lib/types'

type Automaton = Omit<AutomatonConfig, 'kind'>

export const alphabet = ({ transitions }: Automaton) => [...new Set(transitions.map((t) => t.symbol).filter(Boolean))].sort()

/** États atteints sans lire de lettre, dans l'ordre de la liste des états. */
export function closure(automaton: Automaton, from: string[]): string[] {
  const reached = new Set(from)
  for (const state of reached) for (const t of automaton.transitions) if (t.symbol === '' && t.from === state) reached.add(t.to)
  return automaton.states.filter((s) => reached.has(s))
}

function read(automaton: Automaton, from: string[], symbol: string): string[] {
  return closure(automaton, automaton.transitions.filter((t) => t.symbol === symbol && from.includes(t.from)).map((t) => t.to))
}

/** Un état initial, pas d'ε, et au plus une flèche par lettre. Une flèche absente mène au rejet. */
export function isDeterministic({ initial, transitions }: Automaton): boolean {
  return initial.length === 1 && transitions.every((t) => t.symbol) && new Set(transitions.map((t) => `${t.from}\n${t.symbol}`)).size === transitions.length
}

export interface ReadStep {
  /** Lettres déjà lues. */
  count: number
  symbol: string | null
  states: string[]
  /** Flèches suivies pour arriver ici, par leur rang. */
  used: number[]
}

/** Un élément par lettre lue, précédé de la situation de départ. S'arrête dès qu'aucun état n'est possible. */
export function run(automaton: Automaton, word: string): ReadStep[] {
  const steps: ReadStep[] = [{ count: 0, symbol: null, states: closure(automaton, automaton.initial), used: [] }]
  for (const [i, symbol] of [...word].entries()) {
    const before = steps.at(-1)?.states ?? []
    const states = read(automaton, before, symbol)
    const used = automaton.transitions.flatMap((t, rank) =>
      (t.symbol === symbol && before.includes(t.from)) || (t.symbol === '' && states.includes(t.from)) ? [rank] : [],
    )
    steps.push({ count: i + 1, symbol, states, used })
    if (!states.length) break
  }
  return steps
}

export function accepts(automaton: Automaton, word: string): boolean {
  const last = run(automaton, word).at(-1)
  return !!last && last.count === [...word].length && last.states.some((s) => automaton.accepting.includes(s))
}

export const MAX_SUBSETS = 32

export interface Determinized {
  automaton: AutomatonConfig
  /** Ligne par ensemble, dans l'ordre de découverte. `to` suit l'ordre de l'alphabet, avec ∅ si rien n'est atteint. */
  rows: { name: string; accepting: boolean; to: string[] }[]
}

export const EMPTY = '∅'

/** Construction par sous-ensembles. Nulle si elle dépasse {@link MAX_SUBSETS} états. L'ensemble vide n'est pas dessiné. */
export function determinize(automaton: Automaton): Determinized | null {
  const symbols = alphabet(automaton)
  const name = (states: string[]) => (states.length ? `{${states.join(', ')}}` : EMPTY)
  const start = closure(automaton, automaton.initial)
  const sets = new Map([[name(start), start]])
  const rows: Determinized['rows'] = []
  const transitions: AutomatonConfig['transitions'] = []
  for (const [from, states] of sets) {
    if (sets.size > MAX_SUBSETS) return null
    const to = symbols.map((symbol) => {
      const next = read(automaton, states, symbol)
      if (next.length) {
        if (!sets.has(name(next))) sets.set(name(next), next)
        transitions.push({ from, symbol, to: name(next) })
      }
      return name(next)
    })
    rows.push({ name: from, accepting: states.some((s) => automaton.accepting.includes(s)), to })
  }
  return {
    rows,
    automaton: { kind: 'AUTOMATON', states: [...sets.keys()], initial: [name(start)], accepting: rows.filter((r) => r.accepting).map((r) => r.name), transitions },
  }
}
