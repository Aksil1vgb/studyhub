import { describe, expect, it } from 'vitest'
import { accepts, determinize, isDeterministic, run } from './automaton'
import { parse } from './expression'
import { angle, area, crosses, line, perimeter } from './geometry'
import { breadthFirst, depthFirst, dijkstra, kruskal, refusal } from './graph'
import { derive, expand, form, type Tree } from './grammar'
import { replacePages } from './paging'
import { glushkov, parseRegex, writeRegex } from './regex'
import { schedule } from './scheduling'
import { memory, overlaps, translate } from './segmentation'

const edge = (from: string, to: string, weight: number | null = null) => ({ from, to, weight })
const t = (from: string, symbol: string, to: string) => ({ from, symbol, to })
/** Tous les mots sur a et b jusqu'à cette longueur. */
const words = (length: number): string[] => (length ? words(length - 1).flatMap((w) => (w.length === length - 1 ? [w, `${w}a`, `${w}b`] : [w])) : [''])

describe('automate', () => {
  const endsWithAb = { states: ['q0', 'q1', 'q2'], initial: ['q0'], accepting: ['q2'], transitions: [t('q0', 'a', 'q0'), t('q0', 'b', 'q0'), t('q0', 'a', 'q1'), t('q1', 'b', 'q2')] }
  const optional = { states: ['s', 'm', 'f'], initial: ['s'], accepting: ['f'], transitions: [t('s', 'a', 's'), t('s', '', 'm'), t('m', 'b', 'm'), t('m', '', 'f')] }

  it('reconnaît exactement les mots attendus', () => {
    for (const word of words(6)) {
      expect(accepts(endsWithAb, word), word).toBe(word.endsWith('ab'))
      expect(accepts(optional, word), word).toBe(/^a*b*$/.test(word))
    }
  })

  it('montre les états possibles après chaque lettre, et s’arrête au blocage', () => {
    expect(run(endsWithAb, 'ab').map((s) => s.states)).toEqual([['q0'], ['q0', 'q1'], ['q0', 'q2']])
    expect(run(endsWithAb, 'acb').map((s) => s.count)).toEqual([0, 1, 2])
    expect(accepts(endsWithAb, 'abc')).toBe(false)
  })

  it('donne un automate déterministe équivalent', () => {
    for (const automaton of [endsWithAb, optional]) {
      const result = determinize(automaton)
      expect(isDeterministic(automaton)).toBe(false)
      expect(result && isDeterministic(result.automaton)).toBe(true)
      for (const word of words(6)) expect(result && accepts(result.automaton, word), word).toBe(accepts(automaton, word))
    }
    expect(determinize(endsWithAb)?.rows).toEqual([
      { name: '{q0}', accepting: false, to: ['{q0, q1}', '{q0}'] },
      { name: '{q0, q1}', accepting: false, to: ['{q0, q1}', '{q0, q2}'] },
      { name: '{q0, q2}', accepting: true, to: ['{q0, q1}', '{q0}'] },
    ])
  })
})

describe('graphe', () => {
  const weighted = { nodes: ['A', 'B', 'C', 'D', 'E'], directed: true, edges: [edge('A', 'B', 4), edge('A', 'C', 1), edge('C', 'B', 2), edge('B', 'D', 5), edge('C', 'D', 8), edge('D', 'E', 3)] }
  const plain = { nodes: ['A', 'B', 'C', 'D', 'E'], directed: false, edges: [edge('A', 'B'), edge('A', 'C'), edge('B', 'D'), edge('C', 'D'), edge('D', 'E')] }

  it('parcourt en largeur et en profondeur, voisins dans l’ordre de la liste', () => {
    expect(breadthFirst(plain, 'A').at(-1)?.done).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(depthFirst(plain, 'A').at(-1)?.done).toEqual(['A', 'B', 'D', 'C', 'E'])
    expect(breadthFirst(weighted, 'E').at(-1)?.done).toEqual(['E'])
  })

  it('trouve les plus courts chemins', () => {
    const last = dijkstra(weighted, 'A').at(-1)
    expect(last?.distances).toEqual({ A: 0, B: 3, C: 1, D: 8, E: 11 })
    expect(last?.done).toEqual(['A', 'C', 'B', 'D', 'E'])
    expect(last?.edges.toSorted()).toEqual([1, 2, 3, 5])
    expect(refusal({ ...weighted, edges: [edge('A', 'B', -1)] }, 'dijkstra')).toContain('négatif')
  })

  it('trouve un arbre couvrant minimal', () => {
    const graph = { nodes: ['A', 'B', 'C', 'D', 'E'], directed: false, edges: [edge('A', 'B', 1), edge('B', 'C', 4), edge('A', 'C', 3), edge('C', 'D', 2), edge('B', 'D', 5), edge('D', 'E', 6), edge('C', 'E', 7)] }
    expect(kruskal(graph).at(-1)?.edges.toSorted()).toEqual([0, 2, 3, 5])
    expect(kruskal(graph).some((s) => s.text.includes('Total : 12'))).toBe(true)
    expect(refusal(weighted, 'kruskal')).toContain('non orienté')
  })
})

describe('ordonnancement', () => {
  const processes = [{ name: 'P1', arrival: 0, duration: 8 }, { name: 'P2', arrival: 1, duration: 4 }, { name: 'P3', arrival: 2, duration: 9 }, { name: 'P4', arrival: 3, duration: 5 }]
  const waiting = (policy: 'FCFS' | 'SJF' | 'SRTF') => schedule({ processes, quantum: 1 }, policy).meanWaiting

  it('retrouve les temps d’attente moyens du manuel de Silberschatz', () => {
    expect(waiting('SRTF')).toBe(6.5)
    expect(waiting('SJF')).toBe(7.75)
    expect(waiting('FCFS')).toBe(8.75)
    const equal = [24, 3, 3].map((duration, i) => ({ name: `P${i + 1}`, arrival: 0, duration }))
    expect(schedule({ processes: equal, quantum: 4 }, 'RR').rows.map((r) => r.waiting)).toEqual([6, 4, 7])
  })

  it('fait passer un nouvel arrivé avant le processus interrompu, et montre l’attente du processeur', () => {
    const late = [{ name: 'A', arrival: 0, duration: 4 }, { name: 'B', arrival: 2, duration: 1 }, { name: 'C', arrival: 9, duration: 1 }]
    expect(schedule({ processes: late, quantum: 2 }, 'RR').slices.map((s) => [s.name, s.start, s.end])).toEqual([['A', 0, 2], ['B', 2, 3], ['A', 3, 5], [null, 5, 9], ['C', 9, 10]])
    const three = [10, 4, 6].map((duration, i) => ({ name: `P${i + 1}`, arrival: 0, duration }))
    expect(schedule({ processes: three, quantum: 3 }, 'RR').rows.map((r) => r.end)).toEqual([20, 13, 16])
  })
})

it('compte les défauts de page des suites classiques', () => {
  const faults = (references: number[], frames: number, policy: 'FIFO' | 'LRU' | 'OPT') => replacePages(references, frames, policy).filter((s) => s.fault).length
  const belady = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5]
  expect([faults(belady, 3, 'FIFO'), faults(belady, 4, 'FIFO')]).toEqual([9, 10])
  expect(faults(belady, 3, 'LRU')).toBe(10)
  const silberschatz = [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2, 1, 2, 0, 1, 7, 0, 1]
  expect([faults(silberschatz, 3, 'FIFO'), faults(silberschatz, 3, 'LRU'), faults(silberschatz, 3, 'OPT')]).toEqual([15, 12, 9])
})

describe('expression', () => {
  const value = (source: string, x = 2) => parse(source, ['a'])({ x, a: 3 })

  it('respecte les priorités', () => {
    expect([value('1 + 2*3'), value('-x^2'), value('2^3^2'), value('2^-1'), value('8/4/2'), value('1-2-3')]).toEqual([7, -4, 512, 0.5, 1, -4])
    expect([value('a*x + 1'), value('2x'), value('3(x + 1)'), value('x(x-1)')]).toEqual([7, 4, 9, 2])
    expect(value('sin(pi/2) + ln(e) + sqrt(abs(-4))')).toBeCloseTo(4)
  })

  it('refuse ce qui n’est pas une expression', () => {
    for (const source of ['', 'x +', '(x', 'b*x', 'alert(1)', 'constructor', 'x;1', 'sin x', '1 2)']) expect(() => parse(source, ['a']), source).toThrow()
  })
})

describe('grammaire', () => {
  const language = (source: string) => ({ start: 'S', rules: source.split(' ').map((rule) => ({ left: rule.slice(0, 1), right: rule.slice(2) })) })
  const rebuilt = (grammar: ReturnType<typeof language>, word: string) =>
    derive(grammar, word)?.reduce<Tree>((tree, right) => expand(tree, right), { symbol: 'S', children: null })

  it('engendre exactement les mots attendus', () => {
    const [equal, palindromes] = [language('S:aSb S:'), language('S:aSa S:bSb S:a S:b S:')]
    for (const word of words(6)) {
      expect(derive(equal, word) !== null, word).toBe(/^(a*)(b*)$/.test(word) && word.split('a').length === word.split('b').length)
      expect(derive(palindromes, word) !== null, word).toBe(word === [...word].reverse().join(''))
    }
  })

  it('redonne le mot en suivant la dérivation, même avec des règles qui bouclent', () => {
    for (const [grammar, word] of [[language('S:SS S:aSb S:'), 'aabbab'], [language('S:S S:T T:S T:a'), 'a'], [language('S:S+S S:a'), 'a+a+a']] as const) {
      const tree = rebuilt(grammar, word)
      expect(tree && form(tree).join('')).toBe(word)
    }
  })
})

describe('expression régulière', () => {
  it('donne un automate qui accepte exactement les mêmes mots', () => {
    // À gauche, l'écriture du cours. À droite, la même en JavaScript, qui sert de repère.
    const same: [string, RegExp][] = [
      ['(a|b)*ab', /^(a|b)*ab$/],
      ['(a+b)*ab', /^(a|b)*ab$/],
      ['a+', /^a+$/],
      ['(ab)+', /^(ab)+$/],
      ['a?b*(ab|ε)', /^a?b*(ab)?$/],
      ['(a*b*)*', /^(a*b*)*$/],
      ['((a|ε)b+)?a', /^((a|)b+)?a$/],
      ['ε', /^$/],
      ['a*+b', /^(a*|b)$/],
    ]
    for (const [source, expected] of same) {
      const { automaton } = glushkov(parseRegex(source))
      for (const word of words(6)) expect(accepts(automaton, word), `${source} sur « ${word} »`).toBe(expected.test(word))
    }
  })

  it('suit la construction de Glushkov', () => {
    expect(glushkov(parseRegex('(a|b)*ab'))).toMatchObject({ letters: ['a', 'b', 'a', 'b'], first: [1, 2, 3], last: [4], nullable: false, follow: [[1, 2, 3], [1, 2, 3], [4], []] })
    expect(glushkov(parseRegex('a*')).automaton.accepting).toEqual(['0', '1'])
  })

  it('réécrit ce qu’elle a compris, et refuse le reste', () => {
    for (const [source, clear] of [['(a+b)*.a b', '(a | b)*ab'], ['(ab)*|c+', '(ab)* | c+'], ['a(b|c)?', 'a(b | c)?']] as const) expect(writeRegex(parseRegex(source))).toBe(clear)
    for (const wrong of ['', '(a', 'a)', '*a', 'a|', '()', 'a|*b', 'a-b']) expect(() => parseRegex(wrong), wrong).toThrow()
  })
})

it('traduit une adresse segmentée et voit les chevauchements', () => {
  // Table du manuel de Silberschatz.
  const table = [{ name: 'Sous-programme', base: 1400, limit: 1000 }, { name: 'Sqrt', base: 6300, limit: 400 }, { name: 'Programme', base: 4300, limit: 400 }, { name: 'Symboles', base: 3200, limit: 1100 }, { name: 'Pile', base: 4700, limit: 1000 }]
  const [first, , program, symbols] = table
  if (!first || !program || !symbols) throw new Error()
  expect(translate(program, 53)).toBe(4353)
  expect(translate(symbols, 852)).toBe(4052)
  expect(translate(first, 1222)).toBeNull()
  expect(translate(first, 1000)).toBeNull()
  expect(overlaps(table)).toEqual([])
  expect(memory(table).map((z) => z.name)).toEqual([null, 'Sous-programme', null, 'Symboles', 'Programme', 'Pile', null, 'Sqrt'])
  expect(overlaps([{ name: 'A', base: 0, limit: 10 }, { name: 'B', base: 9, limit: 2 }])).toEqual([['A', 'B']])
})

it('mesure une figure', () => {
  const [a, b, c, d] = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }]
  expect(area([a, b, c])).toBe(6)
  expect(perimeter([a, b, c])).toBe(12)
  expect(angle(b, a, c)).toBeCloseTo(90)
  expect(angle(a, a, c)).toBeNull()
  expect(crosses([a, b, c, d])).toBe(false)
  expect(crosses([a, c, b, d])).toBe(true)
  expect(line(a, c)).toEqual({ slope: 0.75, at: 0 })
  expect(line(b, c)).toEqual({ slope: null, at: 4 })
})
