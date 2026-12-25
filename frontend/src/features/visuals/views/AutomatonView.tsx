import { useMemo, useState } from 'react'
import { SelectField, TextField } from '../../../components/Field'
import type { AutomatonConfig } from '../../../lib/types'
import { accepts, alphabet, determinize, isDeterministic, MAX_SUBSETS, run, type ReadStep } from '../engine/automaton'
import { columns, layers } from '../layout'
import NetworkCanvas, { type NetworkLink } from '../NetworkCanvas'
import { StepBar, useSteps } from '../Steps'
import { listed, Table } from './parts'

const MAX_WORD = 30
const size = (name: string) => ({ width: Math.max(58, name.length * 9 + 26), height: 58 })
const shown = (symbol: string) => symbol || 'ε'

export function AutomatonView({ config }: { config: AutomatonConfig }) {
  const [version, setVersion] = useState<'given' | 'subsets'>('given')
  const [word, setWord] = useState('')
  const determinized = useMemo(() => (isDeterministic(config) ? null : determinize(config)), [config])
  const automaton = version === 'subsets' && determinized ? determinized.automaton : config
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Mot à lire"
          value={word}
          maxLength={MAX_WORD}
          autoComplete="off"
          spellCheck={false}
          hint={`Lettres de l’automate : ${listed(alphabet(config))}. Laisse vide pour lire le mot vide, ε.`}
          onChange={(event) => setWord(event.target.value.replace(/\s/g, ''))}
        />
        {determinized && (
          <SelectField label="Automate montré" value={version} onChange={(event) => setVersion(event.target.value as typeof version)}>
            <option value="given">Celui du départ, non déterministe</option>
            <option value="subsets">L’automate déterministe équivalent</option>
          </SelectField>
        )}
      </div>
      <Reader key={`${version} ${word}`} automaton={automaton} word={word} />
      {determinized ? (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">De l’AFN à l’AFD</h2>
          <p className="max-w-prose">
            Chaque état de l’AFD est l’ensemble des états où l’AFN peut se trouver. On part de l’ensemble de départ, on cherche où mène chaque lettre, et on recommence avec chaque nouvel
            ensemble. Un ensemble est final s’il contient un état final. ∅ veut dire que la lecture est bloquée.
          </p>
          <Table label="Table de transition de l’AFD" head={['État', ...alphabet(config)]}>
            {determinized.rows.map((row) => (
              <tr key={row.name}>
                <th scope="row">
                  {row.name}
                  {row.accepting && <span className="font-normal text-soft"> final</span>}
                </th>
                {row.to.map((to, i) => (
                  <td key={i}>{to}</td>
                ))}
              </tr>
            ))}
          </Table>
        </section>
      ) : (
        <p className="text-soft">
          {isDeterministic(config) ? 'Cet automate est déterministe : chaque lettre mène à un seul état au plus.' : `L’automate déterministe aurait plus de ${MAX_SUBSETS} états : il n’est pas dessiné.`}
        </p>
      )}
    </div>
  )
}

function Reader({ automaton, word }: { automaton: AutomatonConfig; word: string }) {
  const reading = useMemo(() => run(automaton, word), [automaton, word])
  const steps = useSteps(reading.length)
  const step = reading[steps.index]
  const layout = useMemo(() => columns(layers(automaton.states, automaton.initial, automaton.transitions), size), [automaton])
  const letters = [...word]

  // Les lettres d'un même trajet partagent une flèche.
  const links = useMemo(() => {
    const merged = new Map<string, NetworkLink & { ranks: number[] }>()
    automaton.transitions.forEach(({ from, symbol, to }, rank) => {
      const link = merged.get(`${from}\n${to}`)
      if (link) {
        link.label += `, ${shown(symbol)}`
        link.ranks.push(rank)
      } else merged.set(`${from}\n${to}`, { from, to, label: shown(symbol), ranks: [rank] })
    })
    return [...merged.values()]
  }, [automaton])

  if (!step) return null
  return (
    <div className="space-y-4">
      <p className="flex min-h-9 flex-wrap items-center gap-1 font-mono text-lg" aria-label={`Mot : ${word || 'mot vide'}`}>
        {letters.length === 0 && <span className="px-2">ε</span>}
        {letters.map((letter, i) => (
          <span
            key={i}
            className={`rounded px-2 py-0.5 ${i === step.count - 1 ? 'bg-primary text-on-primary' : i < step.count ? 'text-soft' : 'bg-panel'}`}
          >
            {letter}
          </span>
        ))}
      </p>
      <NetworkCanvas
        key={automaton.states.join('\n')}
        description={`Automate. États : ${automaton.states.join(', ')}. Initial : ${listed(automaton.initial)}. Final : ${listed(automaton.accepting)}. Transitions : ${automaton.transitions.map((t) => `${t.from} vers ${t.to} par ${shown(t.symbol)}`).join(', ')}.`}
        nodes={automaton.states.map((name) => ({
          name,
          initial: automaton.initial.includes(name),
          accepting: automaton.accepting.includes(name),
          tone: step.states.includes(name) ? 'current' : undefined,
        }))}
        links={links.map(({ ranks, ...link }) => ({ ...link, tone: ranks.some((r) => step.used.includes(r)) ? 'current' : undefined }))}
        directed
        round
        layout={layout}
      />
      <StepBar steps={steps}>
        <Explanation automaton={automaton} word={word} step={step} previous={reading[steps.index - 1]} final={steps.index === steps.last} />
      </StepBar>
    </div>
  )
}

function Explanation({ automaton, word, step, previous, final }: { automaton: AutomatonConfig; word: string; step: ReadStep; previous?: ReadStep; final: boolean }) {
  const { states, symbol, count } = step
  const place = states.length === 1 ? `l’état ${states[0]}` : `l’un des états ${states.join(', ')}`
  const ends = states.filter((s) => automaton.accepting.includes(s))
  return (
    <>
      <p>
        {symbol === null
          ? `Avant de lire, l’automate est dans ${place}.`
          : states.length
            ? `Il lit ${symbol} et passe dans ${place}.`
            : `Il lit ${symbol}, mais aucune flèche ${symbol} ne part de ${previous?.states.join(', ')} : la lecture est bloquée.`}
      </p>
      {final && (
        <p className="mt-1 font-semibold">
          {accepts(automaton, word)
            ? `Le mot ${word || 'vide'} est accepté : ${ends.join(', ')} est final.`
            : `Le mot ${word || 'vide'} est refusé${states.length && count === [...word].length ? ' : la lecture finit sans atteindre un état final' : ''}.`}
        </p>
      )}
    </>
  )
}
