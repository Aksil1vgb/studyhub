import type { AutomatonConfig } from '../../../lib/types'

export type Regex =
  | { type: 'empty' }
  | { type: 'letter'; symbol: string; position: number }
  | { type: 'choice' | 'sequence'; parts: Regex[] }
  /** `*`, `+` après une expression, ou `?`. */
  | { type: 'repeat'; sign: '*' | '+' | '?'; inner: Regex }

const isSymbol = (sign: string | undefined) => !!sign && /[\p{L}\p{Nd}]/u.test(sign)

/**
 * Lit une expression. `|` est le choix. `+` aussi s'il est suivi d'une expression, comme dans un cours de langages ;
 * sinon il répète au moins une fois. Lève une erreur à afficher si elle n'a pas de sens.
 */
export function parseRegex(expression: string): Regex {
  const signs = [...expression.replace(/[\s.]/g, '')]
  let at = 0
  let position = 0
  const starts = (sign: string | undefined) => sign === '(' || isSymbol(sign)
  const isChoice = () => signs[at] === '|' || (signs[at] === '+' && starts(signs[at + 1]))

  function choice(): Regex {
    const parts = [sequence()]
    while (isChoice()) {
      at++
      parts.push(sequence())
    }
    return parts.length === 1 && parts[0] ? parts[0] : { type: 'choice', parts }
  }
  function sequence(): Regex {
    const parts: Regex[] = []
    while (starts(signs[at])) parts.push(repeated())
    if (!parts.length) throw new Error(signs[at] === undefined || signs[at] === ')' ? 'Il manque une expression. Écris ε pour le mot vide.' : `« ${signs[at]} » n’est pas à sa place.`)
    return parts.length === 1 && parts[0] ? parts[0] : { type: 'sequence', parts }
  }
  function repeated(): Regex {
    let inner = atom()
    for (let sign = signs[at]; sign === '*' || sign === '?' || (sign === '+' && !isChoice()); sign = signs[at]) {
      inner = { type: 'repeat', sign, inner }
      at++
    }
    return inner
  }
  function atom(): Regex {
    const sign = signs[at++] ?? ''
    if (sign === '(') {
      const inside = choice()
      if (signs[at++] !== ')') throw new Error('Une parenthèse n’est pas fermée.')
      return inside
    }
    return sign === 'ε' ? { type: 'empty' } : { type: 'letter', symbol: sign, position: ++position }
  }

  const regex = choice()
  if (at < signs.length) throw new Error(`« ${signs[at]} » n’est pas à sa place.`)
  return regex
}

/** L'expression telle qu'elle a été comprise, avec `|` pour le choix. */
export function writeRegex(regex: Regex, label = (letter: { symbol: string; position: number }) => letter.symbol): string {
  const write = (r: Regex, parent: 'choice' | 'sequence' | 'repeat'): string => {
    switch (r.type) {
      case 'empty':
        return 'ε'
      case 'letter':
        return label(r)
      case 'repeat':
        return `${write(r.inner, 'repeat')}${r.sign}`
      case 'choice':
      case 'sequence': {
        const text = r.parts.map((p) => write(p, r.type)).join(r.type === 'choice' ? ' | ' : '')
        return parent === 'repeat' || (r.type === 'choice' && parent === 'sequence') ? `(${text})` : text
      }
    }
  }
  return write(regex, 'choice')
}

export interface Glushkov {
  automaton: AutomatonConfig
  /** Lettre de chaque position, à partir de la position 1. */
  letters: string[]
  first: number[]
  last: number[]
  /** Positions possibles après chaque position. */
  follow: number[][]
  nullable: boolean
}

const union = (...sets: number[][]) => [...new Set(sets.flat())].sort((a, b) => a - b)

/** Automate de Glushkov : un état par lettre écrite, plus l'état 0. Jamais de transition ε. */
export function glushkov(regex: Regex): Glushkov {
  const letters: string[] = []
  const follow: number[][] = []
  const link = (from: number[], to: number[]) => from.forEach((p) => (follow[p - 1] = union(follow[p - 1] ?? [], to)))

  function visit(r: Regex): Pick<Glushkov, 'first' | 'last' | 'nullable'> {
    switch (r.type) {
      case 'empty':
        return { first: [], last: [], nullable: true }
      case 'letter':
        letters[r.position - 1] = r.symbol
        follow[r.position - 1] ??= []
        return { first: [r.position], last: [r.position], nullable: false }
      case 'choice': {
        const parts = r.parts.map(visit)
        return { first: union(...parts.map((p) => p.first)), last: union(...parts.map((p) => p.last)), nullable: parts.some((p) => p.nullable) }
      }
      case 'sequence':
        return r.parts.map(visit).reduce((a, b) => {
          link(a.last, b.first)
          return { first: a.nullable ? union(a.first, b.first) : a.first, last: b.nullable ? union(a.last, b.last) : b.last, nullable: a.nullable && b.nullable }
        })
      case 'repeat': {
        const inner = visit(r.inner)
        if (r.sign !== '?') link(inner.last, inner.first)
        return { ...inner, nullable: inner.nullable || r.sign !== '+' }
      }
    }
  }

  const { first, last, nullable } = visit(regex)
  const arrows = (from: number, to: number[]) => to.map((p) => ({ from: String(from), symbol: letters[p - 1] ?? '', to: String(p) }))
  return {
    letters,
    first,
    last,
    follow,
    nullable,
    automaton: {
      kind: 'AUTOMATON',
      states: ['0', ...letters.map((_, i) => String(i + 1))],
      initial: ['0'],
      accepting: [...(nullable ? [0] : []), ...last].map(String),
      transitions: [...arrows(0, first), ...follow.flatMap((to, i) => arrows(i + 1, to))],
    },
  }
}
