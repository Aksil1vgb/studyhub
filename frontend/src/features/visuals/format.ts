import type { Shape, VisualConfig } from '../../lib/types'
import { parseRegex } from './engine/regex'
import type { Kind } from './visuals'

/** Champs d'un visuel, tels qu'on les écrit à la main. Le serveur vérifie ensuite la cohérence du tout. */
export type Values = Record<string, string>

export interface FieldSpec {
  name: string
  label: string
  hint?: string
  placeholder?: string
  /** Plusieurs lignes. */
  rows?: number
  options?: { value: string; label: string }[]
  initial?: string
}

const lines = (text = '') => text.split('\n').map((l) => l.trim()).filter(Boolean)
/** « ; » sépare les éléments quand un nom contient une virgule ou un espace. */
const items = (text = '') => text.split(text.includes(';') ? ';' : ',').map((s) => s.trim()).filter(Boolean)
const words = (line: string) => (line.includes(';') ? line.split(';').map((s) => s.trim()).filter(Boolean) : line.split(/\s+/))
/** Un nom seul qui contient une virgule est suivi de « ; », pour être relu d'un bloc. */
const list = (names: string[]) => (names.some((n) => n.includes(',')) ? names.map((n) => `${n} ;`).join(' ') : names.join(', '))
const row = (parts: (string | number)[]) => parts.join(parts.some((p) => /\s/.test(String(p))) ? ' ; ' : ' ')
const unique = (names: string[]) => [...new Set(names)]

function number(text: string | undefined, what: string): number {
  const value = Number((text ?? '').trim().replace(',', '.').replace('−', '-') || NaN)
  if (!Number.isFinite(value)) throw new Error(`${what} : « ${text ?? ''} » n’est pas un nombre.`)
  return value
}

function whole(text: string | undefined, what: string): number {
  const value = number(text, what)
  if (!Number.isInteger(value)) throw new Error(`${what} : « ${text} » n’est pas un nombre entier.`)
  return value
}

function parts(line: string, min: number, max: number, example: string): string[] {
  const found = words(line)
  if (found.length < min || found.length > max) throw new Error(`« ${line} » ne suit pas le modèle. Exemple : ${example}`)
  return found
}

interface Format<C> {
  fields: FieldSpec[]
  write: (config: C) => Values
  read: (values: Values) => C
}

const shapes: Record<string, Shape> = { segment: 'SEGMENT', droite: 'LINE', vecteur: 'VECTOR', cercle: 'CIRCLE', polygone: 'POLYGON' }

const formats: { [K in Kind]: Format<Extract<VisualConfig, { kind: K }>> } = {
  AUTOMATON: {
    fields: [
      { name: 'initial', label: 'État initial', placeholder: 'q0', hint: 'S’il y en a plusieurs, sépare-les par des virgules.' },
      { name: 'accepting', label: 'États finaux', placeholder: 'q2' },
      { name: 'transitions', label: 'Transitions', rows: 7, placeholder: 'q0 a q1\nq1 a,b q1\nq1 ε q2', hint: 'Une par ligne : départ, lettre, arrivée. Écris ε ou eps pour le mot vide.' },
    ],
    write: ({ states, initial, accepting, transitions }) => ({
      initial: list(initial),
      accepting: list(accepting),
      // Un état sans flèche tient seul sur sa ligne.
      transitions: [
        ...transitions.map((t) => row([t.from, t.symbol || 'ε', t.to])),
        ...states.filter((s) => !transitions.some((t) => t.from === s || t.to === s) && !initial.includes(s) && !accepting.includes(s)).map((s) => (/\s/.test(s) ? `${s} ;` : s)),
      ].join('\n'),
    }),
    read: ({ initial, accepting, transitions }) => {
      const rows = lines(transitions).map((l) => {
        const found = parts(l, 1, 3, 'q0 a q1')
        if (found.length === 2) throw new Error(`« ${l} » ne suit pas le modèle. Exemple : q0 a q1`)
        return found
      })
      const [starts, ends] = [items(initial), items(accepting)]
      return {
        kind: 'AUTOMATON',
        states: unique([...starts, ...rows.flatMap(([from = '', , to]) => (to === undefined ? [from] : [from, to])), ...ends]),
        initial: starts,
        accepting: ends,
        transitions: rows.flatMap(([from = '', symbol = '', to]) => (to === undefined ? [] : [{ from, symbol, to }])),
      }
    },
  },
  GRAMMAR: {
    fields: [{ name: 'rules', label: 'Règles', rows: 6, placeholder: 'S -> aSb | ε', hint: 'Une majuscule est une variable. La première ligne donne l’axiome. Sépare les choix par |.' }],
    write: ({ start, rules }) => ({
      rules: unique([start, ...rules.map((r) => r.left)])
        .map((left) => `${left} -> ${rules.filter((r) => r.left === left).map((r) => r.right || 'ε').join(' | ')}`)
        .join('\n'),
    }),
    read: ({ rules }) => {
      const read = lines(rules).flatMap((line) => {
        const [, left, right] = /^(\S+)\s*(?:->|→|::=)(.*)$/.exec(line) ?? []
        if (left === undefined || right === undefined) throw new Error(`« ${line} » ne suit pas le modèle. Exemple : S -> aSb | ε`)
        return right.split('|').map((r) => ({ left, right: r.replace(/\s|ε/g, '') }))
      })
      return { kind: 'GRAMMAR', start: read[0]?.left ?? '', rules: read }
    },
  },
  GRAPH: {
    fields: [
      { name: 'directed', label: 'Sorte de graphe', options: [{ value: '', label: 'Non orienté' }, { value: 'oui', label: 'Orienté' }] },
      { name: 'nodes', label: 'Sommets', placeholder: 'A, B, C, D', hint: 'Leur ordre départage les choix possibles pendant un parcours.' },
      { name: 'edges', label: 'Arêtes', rows: 7, placeholder: 'A B 4\nA C 1', hint: 'Une par ligne : départ, arrivée, puis le poids s’il y en a un.' },
    ],
    write: ({ directed, nodes, edges }) => ({
      directed: directed ? 'oui' : '',
      nodes: list(nodes),
      edges: edges.map((e) => row([e.from, e.to, ...(e.weight === null ? [] : [e.weight])])).join('\n'),
    }),
    read: ({ directed, nodes, edges }) => {
      const read = lines(edges).map((line) => {
        const [from = '', to = '', weight] = parts(line, 2, 3, 'A B 4')
        return { from, to, weight: weight === undefined ? null : whole(weight, 'Poids') }
      })
      return { kind: 'GRAPH', directed: directed === 'oui', nodes: unique([...items(nodes), ...read.flatMap((e) => [e.from, e.to])]), edges: read }
    },
  },
  SCHEDULING: {
    fields: [
      { name: 'processes', label: 'Processus', rows: 5, placeholder: 'P1 0 5\nP2 1 3', hint: 'Un par ligne : nom, instant d’arrivée, durée.' },
      { name: 'quantum', label: 'Quantum du tourniquet', initial: '2' },
    ],
    write: ({ processes, quantum }) => ({ processes: processes.map((p) => row([p.name, p.arrival, p.duration])).join('\n'), quantum: String(quantum) }),
    read: ({ processes, quantum }) => ({
      kind: 'SCHEDULING',
      processes: lines(processes).map((line) => {
        const [name = '', arrival, duration] = parts(line, 3, 3, 'P1 0 5')
        return { name, arrival: whole(arrival, 'Arrivée'), duration: whole(duration, 'Durée') }
      }),
      quantum: whole(quantum, 'Quantum'),
    }),
  },
  PAGING: {
    fields: [
      { name: 'references', label: 'Pages demandées, dans l’ordre', placeholder: '7 0 1 2 0 3 0 4' },
      { name: 'frames', label: 'Nombre de cadres en mémoire', initial: '3' },
    ],
    write: ({ references, frames }) => ({ references: references.join(' '), frames: String(frames) }),
    read: ({ references, frames }) => ({ kind: 'PAGING', references: readReferences(references), frames: whole(frames, 'Cadres') }),
  },
  FUNCTION: {
    fields: [
      { name: 'expressions', label: 'Fonctions de x', rows: 3, placeholder: 'a*x^2 + b\nsin(x)', hint: 'Une par ligne, trois au plus. Tu as + - * / ^ et sin, cos, tan, exp, ln, log, sqrt, abs, pi, e.' },
      { name: 'parameters', label: 'Paramètres à faire varier (facultatif)', rows: 3, placeholder: 'a -3 3 1', hint: 'Un par ligne : lettre, minimum, maximum, valeur de départ.' },
      { name: 'from', label: 'x va de', initial: '-5' },
      { name: 'to', label: 'à', initial: '5' },
    ],
    write: ({ expressions, parameters, from, to }) => ({
      expressions: expressions.join('\n'),
      parameters: parameters.map((p) => row([p.name, p.min, p.max, p.value])).join('\n'),
      from: String(from),
      to: String(to),
    }),
    read: ({ expressions, parameters, from, to }) => ({
      kind: 'FUNCTION',
      expressions: lines(expressions),
      parameters: lines(parameters).map((line) => {
        const [name = '', min, max, value] = parts(line, 4, 4, 'a -3 3 1')
        return { name, min: number(min, 'Minimum'), max: number(max, 'Maximum'), value: number(value, 'Valeur') }
      }),
      from: number(from, 'x va de'),
      to: number(to, 'à'),
    }),
  },
  REGEX: {
    fields: [
      {
        name: 'expression',
        label: 'Expression régulière',
        placeholder: '(a|b)*ab',
        hint: 'Le choix s’écrit | ou + entre deux expressions. * répète, + à la fin répète au moins une fois, ? rend facultatif, ε est le mot vide. 11 lettres au plus.',
      },
    ],
    write: ({ expression }) => ({ expression }),
    read: ({ expression = '' }) => {
      parseRegex(expression)
      return { kind: 'REGEX', expression: expression.replace(/\s/g, '') }
    },
  },
  SEGMENTATION: {
    fields: [{ name: 'segments', label: 'Table des segments', rows: 5, placeholder: 'Code 1400 1000\nPile 4300 400', hint: 'Un par ligne : nom, base (adresse de début), limite (taille).' }],
    write: ({ segments }) => ({ segments: segments.map((s) => row([s.name, s.base, s.limit])).join('\n') }),
    read: ({ segments }) => ({
      kind: 'SEGMENTATION',
      segments: lines(segments).map((line) => {
        const [name = '', base, limit] = parts(line, 3, 3, 'Code 1400 1000')
        return { name, base: whole(base, 'Base'), limit: whole(limit, 'Limite') }
      }),
    }),
  },
  GEOMETRY: {
    fields: [
      { name: 'points', label: 'Points', rows: 4, placeholder: 'A 0 0\nB 4 0\nC 0 3', hint: 'Un par ligne : nom, x, y.' },
      { name: 'figures', label: 'Figures', rows: 4, placeholder: 'polygone A B C\ncercle A B', hint: 'Une par ligne : segment, droite, vecteur, cercle (centre puis point du cercle) ou polygone, puis les noms des points.' },
    ],
    write: ({ points, figures }) => ({
      points: points.map((p) => row([p.name, p.x, p.y])).join('\n'),
      figures: figures.map((f) => row([Object.keys(shapes).find((word) => shapes[word] === f.shape) ?? '', ...f.points])).join('\n'),
    }),
    read: ({ points, figures }) => ({
      kind: 'GEOMETRY',
      points: lines(points).map((line) => {
        const [name = '', x, y] = parts(line, 3, 3, 'A 0 0')
        return { name, x: number(x, 'x'), y: number(y, 'y') }
      }),
      figures: lines(figures).map((line) => {
        const [word = '', ...names] = parts(line, 3, 9, 'segment A B')
        const shape = shapes[word.toLowerCase()]
        if (!shape) throw new Error(`« ${word} » n’est pas une figure connue : segment, droite, vecteur, cercle ou polygone.`)
        return { shape, points: names }
      }),
    }),
  },
  DIAGRAM: {
    fields: [{ name: 'links', label: 'Liens', rows: 8, placeholder: 'Processus -> Thread : contient\nThread -> Pile : possède', hint: 'Un par ligne, dans l’ordre où tu veux les dévoiler.' }],
    write: ({ nodes, links }) => ({
      links: [
        ...links.map((l) => `${l.from} -> ${l.to}${l.label && ` : ${l.label}`}`),
        ...nodes.filter((n) => !links.some((l) => l.from === n || l.to === n)),
      ].join('\n'),
    }),
    read: ({ links }) => {
      const rows = lines(links).map((line) => {
        const [from = '', rest] = line.split(/\s*(?:->|→)\s*(.*)/)
        const [to = '', label = ''] = (rest ?? '').split(/\s+:\s+(.*)/)
        return { from: from.trim(), to: to.trim(), label: label.trim() }
      })
      return { kind: 'DIAGRAM', nodes: unique(rows.flatMap((r) => [r.from, r.to].filter(Boolean))), links: rows.filter((r) => r.to) }
    },
  },
  VIDEO: {
    fields: [{ name: 'url', label: 'Adresse de la vidéo', placeholder: 'https://', hint: 'StudyHub garde seulement le lien. La vidéo s’ouvre dans un nouvel onglet.' }],
    write: ({ url }) => ({ url }),
    read: ({ url = '' }) => ({ kind: 'VIDEO', url: url.trim() }),
  },
}

export function readReferences(text = ''): number[] {
  return text.split(/[\s,;]+/).filter(Boolean).map((page) => whole(page, 'Page demandée'))
}

export const fieldsOf = (kind: Kind) => formats[kind].fields
export const emptyValues = (kind: Kind): Values => Object.fromEntries(formats[kind].fields.map((f) => [f.name, f.initial ?? '']))
export const writeConfig = (config: VisualConfig): Values => (formats[config.kind] as Format<VisualConfig>).write(config)
/** Lève une erreur à afficher si une ligne ne suit pas le modèle. */
export const readConfig = (kind: Kind, values: Values): VisualConfig => formats[kind].read(values)
