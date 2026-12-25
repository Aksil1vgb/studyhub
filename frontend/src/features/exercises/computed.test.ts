/* eslint-disable @typescript-eslint/no-non-null-assertion -- un texte mal lu doit faire échouer le test */
import { describe, expect, it } from 'vitest'
import { computedKinds } from './computed'

/** Toujours les mêmes tirages pour une même graine. */
function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
const samples = (value: string) => {
  const kind = computedKinds.find((k) => k.value === value)
  if (!kind) throw new Error(value)
  return Array.from({ length: 150 }, (_, seed) => kind.make(seeded(seed * 7919 + 1)))
}
/** Les corrections sont relues dans le texte, puis refaites par une autre méthode que celle des moteurs. */
const edgesOf = (text: string) => [...text.matchAll(/^- ([A-H]) [–→] ([A-H])(?: : (\d+))?$/gm)].map(([, from, to, weight]) => ({ from: from!, to: to!, weight: Number(weight ?? 1) }))
const after = (text: string, start: string) => (text.split(start)[1] ?? '').split('\n')[0]!.replace(/\.$/, '').trim()

describe('exercices calculés', () => {
  it.each(computedKinds.map((k) => k.value))('%s : énoncé et correction complets, et variés', (value) => {
    const all = samples(value)
    for (const e of all) {
      expect(`${e.title}${e.statement}${e.solution}${e.method}${e.hint}${e.mistakes}`).not.toMatch(/undefined|NaN|null|Infinity|\[object/)
      expect(e.statement.length).toBeLessThan(3000)
      expect(e.solution.length).toBeGreaterThan(40)
    }
    expect(new Set(all.map((e) => e.statement)).size).toBeGreaterThan(130)
  })

  it('parcours en largeur : les distances au départ ne diminuent jamais, tout est visité', () => {
    for (const { statement, solution } of samples('bfs')) {
      const edges = edgesOf(statement)
      const order = after(solution, 'Ordre de visite : ').split(', ')
      const far = new Map([['A', 0]])
      for (let round = 0; round < 8; round++) for (const { from, to } of edges) for (const [a, b] of [[from, to], [to, from]] as const)
        if (far.has(a)) far.set(b, Math.min(far.get(b) ?? Infinity, far.get(a)! + 1))
      expect([...order].sort().join('')).toBe('ABCDEFG')
      expect(order.map((n) => far.get(n)!)).toEqual(order.map((n) => far.get(n)!).toSorted((a, b) => a - b))
    }
  })

  it('parcours en profondeur : chaque sommet est relié au plus récent qui a encore un voisin libre', () => {
    for (const { statement, solution } of samples('dfs')) {
      const edges = edgesOf(statement)
      const near = (n: string) => edges.flatMap((e) => (e.from === n ? [e.to] : e.to === n ? [e.from] : [])).sort()
      const expected: string[] = ['A']
      while (expected.length < 7) {
        const from = expected.findLast((n) => near(n).some((x) => !expected.includes(x)))!
        expected.push(near(from).find((x) => !expected.includes(x))!)
      }
      expect(after(solution, 'Ordre de visite : ')).toBe(expected.join(', '))
    }
  })

  it('Dijkstra : mêmes distances que Bellman-Ford, et le chemin a la bonne longueur', () => {
    for (const { statement, solution } of samples('dijkstra')) {
      const edges = edgesOf(statement)
      const far: Record<string, number> = { A: 0 }
      for (let round = 0; round < 6; round++) for (const { from, to, weight } of edges) if (from in far) far[to] = Math.min(far[to] ?? Infinity, far[from]! + weight)
      const given = Object.fromEntries([...solution.matchAll(/^- ([A-F]) : (\d+)$/gm)].map(([, n, d]) => [n, Number(d)]))
      expect(given).toEqual(far)
      const [, path, length] = /: ([A-F](?: → [A-F])+), de longueur (\d+)/.exec(solution)!
      const nodes = path!.split(' → ')
      expect(nodes.slice(1).reduce((sum, to, i) => sum + edges.find((e) => e.from === nodes[i] && e.to === to)!.weight, 0)).toBe(Number(length))
      expect(far[nodes.at(-1)!]).toBe(Number(length))
    }
  })

  it('Kruskal : même poids que Prim', () => {
    for (const { statement, solution } of samples('kruskal')) {
      const edges = edgesOf(statement)
      const reached = new Set('A')
      let total = 0
      while (reached.size < 6) {
        const next = edges.filter((e) => reached.has(e.from) !== reached.has(e.to)).toSorted((a, b) => a.weight - b.weight)[0]!
        reached.add(next.from).add(next.to)
        total += next.weight
      }
      expect(solution).toContain(`= ${total}.`)
    }
  })

  it('ordonnancement : la règle est respectée à chaque instant et l’attente se retrouve sur la frise', () => {
    for (const { statement, solution } of samples('scheduling')) {
      const tasks = [...statement.matchAll(/^- (P\d) : arrivée à (\d+) ms, durée (\d+) ms$/gm)].map(([, name, arrival, duration]) => ({ name: name!, arrival: +arrival!, duration: +duration! }))
      const quantum = Number(/quantum de (\d)/.exec(statement)?.[1] ?? Infinity)
      const slices = [...solution.matchAll(/^- de (\d+) à (\d+) : (P\d)$/gm)].map(([, start, end, name]) => ({ start: +start!, end: +end!, name: name! }))
      const at = slices.flatMap((s) => Array.from({ length: s.end - s.start }, () => s.name))
      let waited = 0
      for (const t of tasks) {
        expect(at.filter((n) => n === t.name)).toHaveLength(t.duration)
        expect(at.indexOf(t.name)).toBeGreaterThanOrEqual(t.arrival)
        waited += at.lastIndexOf(t.name) + 1 - t.arrival - t.duration
      }
      expect(solution).toContain(`Attente moyenne : ${waited} ÷ 4`)
      const left = (name: string, time: number) => tasks.find((t) => t.name === name)!.duration - at.slice(0, time).filter((n) => n === name).length
      const ready = (time: number) => tasks.filter((t) => t.arrival <= time && left(t.name, time) > 0)
      if (statement.includes('SRTF')) at.forEach((name, time) => expect(left(name, time)).toBe(Math.min(...ready(time).map((t) => left(t.name, time)))))
      if (statement.includes('SJF')) for (const s of slices) expect(s.end - s.start).toBe(Math.min(...ready(s.start).map((t) => t.duration)))
      if (statement.includes('FCFS')) expect(slices.map((s) => s.name)).toEqual(['P1', 'P2', 'P3', 'P4'])
      if (statement.includes('Round Robin')) {
        const queue: string[] = []
        const arrivals = (from: number, to: number) => tasks.filter((t) => t.arrival > from && t.arrival <= to).map((t) => t.name)
        queue.push('P1')
        for (const s of slices) {
          expect(queue.shift()).toBe(s.name)
          expect(s.end - s.start).toBe(Math.min(quantum, left(s.name, s.start)))
          queue.push(...arrivals(s.start, s.end), ...(left(s.name, s.end) > 0 ? [s.name] : []))
        }
      }
    }
  })

  it('pages : le nombre de défauts se retrouve avec une autre écriture de chaque règle', () => {
    for (const { statement, solution } of samples('paging')) {
      const pages = statement.split('\n')[1]!.split(', ').map(Number)
      const least = (from: number, loaded: number[]): number => {
        // Optimal : le meilleur de tous les choix possibles, sans règle.
        if (from === pages.length) return 0
        const page = pages[from]!
        if (loaded.includes(page)) return least(from + 1, loaded)
        return 1 + (loaded.length < 3 ? least(from + 1, [...loaded, page]) : Math.min(...loaded.map((out) => least(from + 1, [...loaded.filter((p) => p !== out), page]))))
      }
      const queued = (refresh: boolean) => {
        let list: number[] = []
        return pages.filter((page) => {
          const fault = !list.includes(page)
          if (fault) list = [...list, page].slice(-3)
          else if (refresh) list = [...list.filter((p) => p !== page), page]
          return fault
        }).length
      }
      const expected = statement.includes('optimal') ? least(0, []) : queued(statement.includes('LRU'))
      expect(solution).toContain(`Défauts de page : ${expected}, `)
    }
  })

  it('segmentation : une seule adresse valide, et la limite est refusée', () => {
    for (const { statement, solution } of samples('segmentation')) {
      const table = [...statement.matchAll(/base (\d+), limite (\d+)/g)].map(([, base, limit]) => ({ base: +base!, limit: +limit! }))
      const sorted = table.toSorted((a, b) => a.base - b.base)
      sorted.slice(1).forEach((s, i) => expect(s.base).toBeGreaterThanOrEqual(sorted[i]!.base + sorted[i]!.limit))
      const asked = [...statement.matchAll(/^- \((\d), (\d+)\)$/gm)].map(([, s, offset]) => [+s!, +offset!] as const)
      expect(asked).toHaveLength(3)
      for (const [s, offset] of asked) {
        const { base, limit } = table[s]!
        expect(solution).toContain(offset < limit ? `= ${base + offset}.` : `(${s}, ${offset}) : ${offset} ≥ ${limit}, donc erreur`)
      }
      expect(asked.filter(([s, offset]) => offset < table[s]!.limit)).toHaveLength(1)
    }
  })

  it('déterminisation : les deux automates acceptent les mêmes mots', () => {
    const words = ['']
    for (const word of words) if (word.length < 6) words.push(`${word}a`, `${word}b`)
    for (const { statement, solution } of samples('subsets').slice(0, 60)) {
      const goes = new Map([...statement.matchAll(/^- depuis (q\d), en lisant ([ab]) : (.*)$/gm)].map(([, from, symbol, to]) => [`${from}${symbol}`, to!.match(/q\d/g) ?? []]))
      const final = /l’état final est (q\d)/.exec(statement)![1]!
      const rows = new Map([...solution.matchAll(/^\d+\. (\{.*?\}) : en lisant a, (.*?) ; en lisant b, (.*?)\.$/gm)].map(([, name, a, b]) => [name!, { a: a!, b: b! }]))
      const finals: string[] = after(solution, 'États finaux : ').split(', car')[0]!.match(/\{.*?\}/g) ?? []
      expect(solution).toContain(`a ${rows.size} états accessibles`)
      const accepts = (word: string, state = 'q0'): boolean => (word ? (goes.get(state + word[0]) ?? []).some((next) => accepts(word.slice(1), next)) : state === final)
      for (const word of words) {
        let state = '{q0}'
        for (const letter of word) state = state === '∅' ? state : rows.get(state)![letter as 'a' | 'b']
        expect(finals.includes(state)).toBe(accepts(word))
      }
    }
  })
})
