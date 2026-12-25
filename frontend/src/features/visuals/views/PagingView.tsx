import { useMemo, useState } from 'react'
import { SelectField, TextField } from '../../../components/Field'
import { count } from '../../../lib/format'
import type { PagingConfig } from '../../../lib/types'
import { replacements, replacePages, type PagingStep, type Replacement } from '../engine/paging'
import { readReferences } from '../format'
import { StepBar, useSteps } from '../Steps'
import { NumberField, Table } from './parts'

const MAX_FRAMES = 8
const MAX_REFERENCES = 40
const faults = (steps: PagingStep[]) => steps.filter((s) => s.fault).length

export function PagingView({ config }: { config: PagingConfig }) {
  const [text, setText] = useState(config.references.join(' '))
  const [references, setReferences] = useState(config.references)
  const [error, setError] = useState<string>()
  const [frames, setFrames] = useState(config.frames)
  const [policy, setPolicy] = useState<Replacement>('FIFO')
  const steps = useMemo(() => replacePages(references, frames, policy), [references, frames, policy])

  function change(value: string) {
    setText(value)
    try {
      const next = readReferences(value)
      const valid = next.length > 0 && next.length <= MAX_REFERENCES && next.every((p) => p >= 0)
      setError(valid ? undefined : `Donne entre 1 et ${MAX_REFERENCES} numéros de page.`)
      if (valid) setReferences(next)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : undefined)
    }
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Quelle page sort ?" hint={replacements.find((r) => r.value === policy)?.rule} value={policy} onChange={(event) => setPolicy(event.target.value as Replacement)}>
          {replacements.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <NumberField label="Cadres en mémoire" value={frames} min={1} max={MAX_FRAMES} onChange={setFrames} />
        <div className="sm:col-span-2">
          <TextField label="Pages demandées" value={text} error={error} hint="Tes essais ne changent pas le visuel enregistré." onChange={(event) => change(event.target.value)} />
        </div>
      </div>
      <Memory key={JSON.stringify([references, frames, policy])} steps={steps} frames={frames} />
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Défauts de page selon le nombre de cadres</h2>
        <Table label="Défauts de page selon le nombre de cadres" head={['Cadres', ...replacements.map((r) => r.label.split(',')[0])]}>
          {Array.from({ length: MAX_FRAMES }, (_, i) => i + 1).map((n) => (
            <tr key={n} className={n === frames ? 'font-semibold' : ''}>
              <th scope="row">{n}</th>
              {replacements.map(({ value }) => (
                <td key={value}>{faults(replacePages(references, n, value))}</td>
              ))}
            </tr>
          ))}
        </Table>
        <p className="max-w-prose text-soft">Avec FIFO, il arrive qu’un cadre de plus donne plus de défauts : c’est l’anomalie de Belady. Essaie 1 2 3 4 1 2 5 1 2 3 4 5 avec 3, puis 4 cadres.</p>
      </section>
    </div>
  )
}

function Memory({ steps: all, frames }: { steps: PagingStep[]; frames: number }) {
  const steps = useSteps(all.length, true)
  const now = all[steps.index]
  if (!now) return null
  const column = (i: number) => (i === steps.index ? 'bg-hover' : i > steps.index ? 'invisible' : '')
  return (
    <div className="space-y-4">
      <div role="region" aria-label="Contenu de la mémoire" tabIndex={0} className="overflow-x-auto">
        <table className="text-center tabular-nums">
          <thead>
            <tr>
              <th scope="row" className="pr-4 text-left font-medium whitespace-nowrap">Page demandée</th>
              {all.map((s, i) => (
                <th key={i} scope="col" className={`min-w-10 px-2 py-2 font-semibold ${i === steps.index ? 'bg-hover' : ''}`}>
                  {s.page}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: frames }, (_, frame) => (
              <tr key={frame}>
                <th scope="row" className="pr-4 text-left font-normal text-soft">Cadre {frame + 1}</th>
                {all.map((s, i) => (
                  <td key={i} className={`border border-line py-1.5 ${column(i)} ${s.fault && s.frames[frame] === s.page ? 'font-bold text-primary' : ''}`}>
                    {s.frames[frame]}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row" className="pr-4 text-left font-normal text-soft">Défaut</th>
              {all.map((s, i) => (
                <td key={i} className={`py-1.5 font-semibold ${column(i)}`}>{s.fault && <abbr title="Défaut de page" className="no-underline">D</abbr>}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <StepBar steps={steps}>
        <p>
          Page {now.page} :{' '}
          {!now.fault ? 'elle est déjà en mémoire.' : now.evicted === null ? 'défaut de page, elle entre dans un cadre vide.' : `défaut de page, elle remplace la page ${now.evicted}.`}{' '}
          <span className="text-soft">{count(faults(all.slice(0, steps.index + 1)), 'défaut')} jusqu’ici.</span>
        </p>
      </StepBar>
    </div>
  )
}
