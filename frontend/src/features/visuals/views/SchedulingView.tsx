import { useMemo, useState } from 'react'
import { Button } from '../../../components/Button'
import { SelectField } from '../../../components/Field'
import { decimal } from '../../../lib/format'
import type { SchedulingConfig } from '../../../lib/types'
import { policies, schedule, type Policy, type Schedule } from '../engine/scheduling'
import { StepBar, useSteps } from '../Steps'
import { NumberCell, NumberField, Table } from './parts'

export function SchedulingView({ config }: { config: SchedulingConfig }) {
  const [trial, setTrial] = useState(config)
  const [policy, setPolicy] = useState<Policy>('FCFS')
  const result = useMemo(() => schedule(trial, policy), [trial, policy])
  const change = (rank: number, value: { arrival?: number; duration?: number }) =>
    setTrial({ ...trial, processes: trial.processes.map((p, i) => (i === rank ? { ...p, ...value } : p)) })
  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Ordonnancement" hint={policies.find((p) => p.value === policy)?.rule} value={policy} onChange={(event) => setPolicy(event.target.value as Policy)}>
          {policies.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {policy === 'RR' && <NumberField label="Quantum" value={trial.quantum} min={1} max={50} onChange={(quantum) => setTrial({ ...trial, quantum })} />}
      </div>
      <Gantt key={JSON.stringify([trial, policy])} result={result} />
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Changer les processus</h2>
        <Table label="Processus" head={['Processus', 'Arrivée', 'Durée', 'Fin', 'Rotation', 'Attente']}>
          {result.rows.map((row, rank) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              <td>
                <NumberCell label={`Arrivée de ${row.name}`} value={row.arrival} min={0} max={100} onChange={(arrival) => change(rank, { arrival })} />
              </td>
              <td>
                <NumberCell label={`Durée de ${row.name}`} value={row.duration} min={1} max={50} onChange={(duration) => change(rank, { duration })} />
              </td>
              <td>{row.end}</td>
              <td>{row.turnaround}</td>
              <td>{row.waiting}</td>
            </tr>
          ))}
        </Table>
        <p className="max-w-prose text-sm text-soft">Rotation = fin − arrivée. Attente = rotation − durée. Tes essais ne changent pas le visuel enregistré.</p>
        {trial !== config && <Button onClick={() => setTrial(config)}>Revenir aux valeurs enregistrées</Button>}
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Comparer</h2>
        <Table label="Comparaison des ordonnancements" head={['Ordonnancement', 'Attente moyenne', 'Rotation moyenne']}>
          {policies.map(({ value, label }) => {
            const { meanWaiting, meanTurnaround } = schedule(trial, value)
            return (
              <tr key={value}>
                <th scope="row">
                  {label}
                  {value === 'RR' && `, quantum ${trial.quantum}`}
                </th>
                <td>{decimal(meanWaiting)}</td>
                <td>{decimal(meanTurnaround)}</td>
              </tr>
            )
          })}
        </Table>
      </section>
    </div>
  )
}

function Gantt({ result: { slices, rows } }: { result: Schedule }) {
  const steps = useSteps(slices.length, true)
  const now = slices[steps.index]
  const end = slices.at(-1)?.end ?? 1
  const unit = [1, 2, 5, 10, 20, 50].find((u) => end / u <= 14) ?? 100
  const percent = (time: number) => `${(100 * time) / end}%`
  const seen = slices.slice(0, steps.index + 1)
  if (!now) return null
  return (
    <div className="space-y-4">
      <figure
        aria-label={`Diagramme de Gantt. ${slices.map((s) => `De ${s.start} à ${s.end} : ${s.name ?? 'processeur libre'}`).join('. ')}.`}
        className="grid grid-cols-[minmax(2.5rem,auto)_1fr] gap-x-3 gap-y-1.5"
      >
        {rows.map(({ name, arrival, end: finish }) => (
          <div key={name} className="contents">
            <span className="self-center font-medium">{name}</span>
            <div className="relative h-9 rounded bg-panel">
              {/* Trait fin : le processus est là et attend. */}
              <span className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-field" style={{ left: percent(arrival), width: percent(Math.max(0, Math.min(finish, now.end) - arrival)) }} />
              {seen.filter((s) => s.name === name).map((s) => (
                <span
                  key={s.start}
                  className={`absolute inset-y-0 rounded-sm border-r-2 border-panel ${s === now ? 'bg-primary' : 'bg-[color-mix(in_oklab,var(--primary)_55%,var(--page))]'}`}
                  style={{ left: percent(s.start), width: percent(s.end - s.start) }}
                />
              ))}
            </div>
          </div>
        ))}
        <span />
        <div className="relative h-6 text-sm text-soft tabular-nums">
          {Array.from({ length: Math.floor(end / unit) + 1 }, (_, i) => i * unit).map((time) => (
            <span key={time} className="absolute -translate-x-1/2" style={{ left: percent(time) }}>
              {time}
            </span>
          ))}
        </div>
      </figure>
      <p className="text-sm text-soft">Barre pleine : le processus utilise le processeur. Trait fin : il attend.</p>
      <StepBar steps={steps}>
        <p>
          De {now.start} à {now.end} : {now.name ? `${now.name} utilise le processeur.` : 'aucun processus n’est prêt, le processeur est libre.'}
          {rows.some((r) => r.name === now.name && r.end === now.end) && ` ${now.name} se termine à ${now.end}.`}
        </p>
      </StepBar>
    </div>
  )
}
