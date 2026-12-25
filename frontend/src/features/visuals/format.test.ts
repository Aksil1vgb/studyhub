import { expect, it } from 'vitest'
import type { VisualConfig } from '../../lib/types'
import { emptyValues, readConfig, writeConfig } from './format'
import { arrows, circle, columns, layers, rows } from './layout'

const examples: VisualConfig[] = [
  { kind: 'AUTOMATON', states: ['q0', '{q1, q2}', 'puits seul'], initial: ['q0'], accepting: ['{q1, q2}'], transitions: [{ from: 'q0', symbol: 'a', to: '{q1, q2}' }] },
  { kind: 'GRAMMAR', start: 'S', rules: [{ left: 'S', right: 'aTb' }, { left: 'S', right: '' }, { left: 'T', right: 'S' }] },
  { kind: 'GRAPH', nodes: ['B', 'A', 'Gare du Nord'], directed: true, edges: [{ from: 'A', to: 'B', weight: -4 }, { from: 'B', to: 'Gare du Nord', weight: 2 }] },
  { kind: 'GRAPH', nodes: ['A', 'B', 'C'], directed: false, edges: [{ from: 'A', to: 'B', weight: null }] },
  { kind: 'SCHEDULING', processes: [{ name: 'P1', arrival: 0, duration: 5 }], quantum: 3 },
  { kind: 'PAGING', references: [7, 0, 1], frames: 3 },
  { kind: 'FUNCTION', expressions: ['a*x^2', 'sin(x)'], parameters: [{ name: 'a', min: -1.5, max: 3, value: 1 }], from: -5, to: 5 },
  { kind: 'REGEX', expression: '(a|b)*ab' },
  { kind: 'SEGMENTATION', segments: [{ name: 'Code', base: 1400, limit: 1000 }, { name: 'Données lues', base: 0, limit: 20 }] },
  { kind: 'GEOMETRY', points: [{ name: 'A', x: -1.5, y: 0 }, { name: 'B', x: 3, y: 2 }, { name: 'C', x: 0, y: 4 }], figures: [{ shape: 'POLYGON', points: ['A', 'B', 'C'] }, { shape: 'LINE', points: ['A', 'B'] }] },
  { kind: 'DIAGRAM', nodes: ['Processus', 'Thread', 'Tas : partagé', 'Isolé'], links: [{ from: 'Processus', label: 'contient', to: 'Thread' }, { from: 'Thread', label: '', to: 'Processus' }, { from: 'Tas : partagé', label: 'est dans', to: 'Processus' }] },
  { kind: 'VIDEO', url: 'https://exemple.fr/v' },
]

it('relit exactement ce qu’il écrit', () => {
  for (const config of examples) expect(readConfig(config.kind, writeConfig(config)), config.kind).toEqual(config)
})

it('accepte les variantes de saisie courantes', () => {
  expect(readConfig('GRAMMAR', { rules: 'S → a S | b\n' })).toEqual({ kind: 'GRAMMAR', start: 'S', rules: [{ left: 'S', right: 'aS' }, { left: 'S', right: 'b' }] })
  expect(readConfig('FUNCTION', { ...emptyValues('FUNCTION'), expressions: 'x', from: '-0,5' })).toMatchObject({ from: -0.5, to: 5 })
  expect(readConfig('PAGING', { references: '1, 2;3  4', frames: '3' })).toMatchObject({ references: [1, 2, 3, 4] })
})

it('dit quelle ligne ne suit pas le modèle', () => {
  expect(() => readConfig('AUTOMATON', { initial: 'q0', accepting: '', transitions: 'q0 q1' })).toThrow('« q0 q1 »')
  expect(() => readConfig('SCHEDULING', { processes: 'P1 0 cinq', quantum: '2' })).toThrow('« cinq » n’est pas un nombre')
  expect(() => readConfig('GRAPH', { directed: '', nodes: '', edges: 'A B 1,5' })).toThrow('nombre entier')
  expect(() => readConfig('GRAMMAR', { rules: 'aSb' })).toThrow('Exemple')
  expect(() => readConfig('REGEX', { expression: '(a|b' })).toThrow('parenthèse')
  expect(() => readConfig('GEOMETRY', { points: 'A 0 0\nB 1 1', figures: 'carré A B' })).toThrow('« carré »')
})

it('place chaque nœud à part et trace chaque lien, boucles comprises', () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F']
  const links = [{ from: 'A', to: 'B' }, { from: 'B', to: 'A' }, { from: 'B', to: 'B' }, { from: 'A', to: 'C' }, { from: 'C', to: 'D' }]
  const size = { width: 60, height: 50 }
  const ranks = layers(names, ['A'], links)
  expect(ranks.flat().toSorted()).toEqual(names)
  for (const boxes of [columns(ranks, () => size), rows(ranks, size, 2), circle(names, () => size)]) {
    const placed = Object.values(boxes)
    for (const [i, a] of placed.entries()) for (const b of placed.slice(i + 1)) expect(Math.abs(a.x - b.x) >= 60 || Math.abs(a.y - b.y) >= 50).toBe(true)
    const drawn = arrows(boxes, links, true)
    expect(drawn.every((a) => a && !a.path.includes('NaN'))).toBe(true)
    // Aller et retour ne se superposent pas.
    expect(drawn[0]?.label).not.toEqual(drawn[1]?.label)
  }
})
