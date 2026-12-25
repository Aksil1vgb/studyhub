import { useMemo, useState } from 'react'
import { Button } from '../../../components/Button'
import { TextField } from '../../../components/Field'
import type { GrammarConfig } from '../../../lib/types'
import { derive, EPSILON, expand, form, isVariable, type Tree } from '../engine/grammar'
import { StepBar, useSteps } from '../Steps'

const MAX_WORD = 14
/** Au-delà, l'arbre ne se lit plus. */
const MAX_LENGTH = 24

export function GrammarView({ config }: { config: GrammarConfig }) {
  const { start, rules } = config
  const [word, setWord] = useState('')
  const [notice, setNotice] = useState<string>()
  const [applied, setApplied] = useState<string[]>([])
  const trees = useMemo(() => {
    const all: Tree[] = [{ symbol: start, children: null }]
    for (const right of applied) all.push(expand(all.at(-1) as Tree, right))
    return all
  }, [start, applied])
  const steps = useSteps(trees.length)
  const tree = trees[steps.index]
  const forms = trees.slice(0, steps.index + 1).map((t) => form(t).join('') || EPSILON)
  const variable = tree && form(tree).find(isVariable)
  const long = !!tree && form(tree).length > MAX_LENGTH

  function search() {
    const found = derive(config, word)
    setNotice(found ? undefined : `Le mot ${word || 'vide'} n’est pas engendré par cette grammaire.`)
    setApplied(found ?? [])
    steps.go(0)
  }

  return (
    <div className="space-y-6">
      <section aria-label="Règles">
        <ul className="font-mono text-lg">
          {[...new Set([start, ...rules.map((r) => r.left)])].map((left) => (
            <li key={left}>
              {left} → {rules.filter((r) => r.left === left).map((r) => r.right || EPSILON).join(' | ')}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-soft">L’axiome est {start}.</p>
      </section>
      <form
        className="flex max-w-xl flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          search()
        }}
      >
        <div className="min-w-48 flex-1">
          <TextField label="Mot à engendrer" value={word} maxLength={MAX_WORD} autoComplete="off" spellCheck={false} placeholder="vide pour ε" onChange={(event) => setWord(event.target.value.replace(/\s/g, ''))} />
        </div>
        <Button type="submit">Trouver une dérivation</Button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {tree && <TreeDrawing tree={tree} />}
      <StepBar steps={steps}>
        <p className="font-mono wrap-anywhere">{forms.join(' ⇒ ')}</p>
        {!variable && <p className="mt-1 font-semibold">Il ne reste aucune variable : le mot {forms.at(-1)} est engendré.</p>}
      </StepBar>
      {variable && (
        <section className="space-y-2">
          <h2 className="font-medium">{long ? 'Ce mot devient trop long pour être dessiné. Reviens en arrière.' : `Ou choisis toi-même par quoi remplacer ${variable}, la variable la plus à gauche`}</h2>
          {!long && (
            <div className="flex flex-wrap gap-2">
              {rules.filter((r) => r.left === variable).map(({ right }) => (
                <Button
                  key={right}
                  className="font-mono"
                  onClick={() => {
                    setNotice(undefined)
                    setApplied([...applied.slice(0, steps.index), right])
                    steps.go(steps.index + 1)
                  }}
                >
                  {variable} → {right || EPSILON}
                </Button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

interface Placed {
  symbol: string
  x: number
  y: number
  leaf: boolean
  parent?: Placed
}

function place(tree: Tree): Placed[] {
  const all: Placed[] = []
  let next = 0
  const visit = (node: Tree, depth: number, parent?: Placed): Placed => {
    const placed: Placed = { symbol: node.symbol, x: 0, y: depth, leaf: !node.children, parent }
    all.push(placed)
    const children = (node.children ?? []).map((child) => visit(child, depth + 1, placed))
    placed.x = children.length ? ((children[0]?.x ?? 0) + (children.at(-1)?.x ?? 0)) / 2 : next++
    return placed
  }
  visit(tree, 0)
  return all
}

function TreeDrawing({ tree }: { tree: Tree }) {
  const nodes = place(tree)
  const width = Math.max(...nodes.map((n) => n.x)) * 44 + 48
  const height = Math.max(...nodes.map((n) => n.y)) * 58 + 48
  const x = (n: Placed) => n.x * 44 + 24
  const y = (n: Placed) => n.y * 58 + 24
  return (
    <div role="region" aria-label="Arbre de dérivation" tabIndex={0} className="overflow-x-auto rounded-lg border border-line p-3">
      <svg role="img" aria-label={`Arbre de dérivation de ${form(tree).join('') || EPSILON}`} width={width} height={height} className="mx-auto">
        {nodes.map((n, i) => n.parent && <path key={i} d={`M ${x(n.parent)} ${y(n.parent)} L ${x(n)} ${y(n)}`} stroke="var(--field)" strokeWidth="1.5" />)}
        {nodes.map((n, i) => (
          <g key={i}>
            <circle cx={x(n)} cy={y(n)} r="16" fill="var(--page)" stroke={isVariable(n.symbol) ? 'var(--primary)' : 'none'} strokeWidth="2" strokeDasharray={n.leaf ? '4 3' : undefined} />
            <text x={x(n)} y={y(n) + 6} textAnchor="middle" fontSize="18" fontWeight={isVariable(n.symbol) ? 600 : 400} fill="var(--ink)">
              {n.symbol}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}
