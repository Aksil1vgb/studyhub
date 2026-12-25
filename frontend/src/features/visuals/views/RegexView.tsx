import { useMemo, useState } from 'react'
import { TextField } from '../../../components/Field'
import type { RegexConfig } from '../../../lib/types'
import { glushkov, parseRegex, writeRegex, type Regex } from '../engine/regex'
import { AutomatonView } from './AutomatonView'
import { Fact, listed, Table } from './parts'

const MAX_LETTERS = 11

function read(expression: string): Regex | string {
  try {
    const regex = parseRegex(expression)
    return glushkov(regex).letters.length > MAX_LETTERS ? `${MAX_LETTERS} lettres au maximum, pour que l’automate reste lisible.` : regex
  } catch (error) {
    return error instanceof Error ? error.message : 'Expression illisible.'
  }
}

export function RegexView({ config }: { config: RegexConfig }) {
  const [text, setText] = useState(config.expression)
  const regex = useMemo(() => read(text), [text])
  return (
    <div className="space-y-8">
      <div className="max-w-xl">
        <TextField
          label="Expression"
          value={text}
          maxLength={60}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          error={typeof regex === 'string' ? regex : undefined}
          hint="Change-la pour voir l’automate changer. Le visuel enregistré reste le même."
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      {typeof regex !== 'string' && <Built key={text} regex={regex} />}
    </div>
  )
}

const positions = (list: number[]) => (list.length ? list.join(', ') : '∅')

function Built({ regex }: { regex: Regex }) {
  const { automaton, letters, first, last, follow, nullable } = useMemo(() => glushkov(regex), [regex])
  return (
    <>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Construire l’automate de Glushkov</h2>
        <p className="max-w-prose">
          On numérote les lettres de l’expression. Chaque numéro devient un état, et 0 est l’état de départ. Une flèche arrivant sur un état porte toujours la lettre de cet état : il n’y a pas
          de transition ε.
        </p>
        <Fact label="Expression comprise">
          <span className="font-mono text-lg">{writeRegex(regex)}</span>
        </Fact>
        <Fact label="Lettres numérotées">
          <span className="font-mono text-lg">{writeRegex(regex, ({ symbol, position }) => `${symbol}${[...String(position)].map((digit) => '₀₁₂₃₄₅₆₇₈₉'[Number(digit)]).join('')}`)}</span>
        </Fact>
        <Fact label="Premières, reliées à 0">{positions(first)}</Fact>
        <Fact label="Dernières, états finaux">
          {listed(last.map(String))}
          {nullable && ', et 0 car le mot vide convient'}
        </Fact>
        {letters.length > 0 && (
          <Table label="Suivants de chaque lettre" head={['État', 'Lettre', 'Peut être suivi de']}>
            {letters.map((letter, i) => (
              <tr key={i}>
                <th scope="row">{i + 1}</th>
                <td className="font-mono">{letter}</td>
                <td>{positions(follow[i] ?? [])}</td>
              </tr>
            ))}
          </Table>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Lire un mot</h2>
        <AutomatonView config={automaton} />
      </section>
    </>
  )
}
