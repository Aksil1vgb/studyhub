import { useState } from 'react'
import { Button } from '../../../components/Button'
import { SelectField } from '../../../components/Field'
import type { SegmentationConfig } from '../../../lib/types'
import { memory, overlaps, translate, type Segment } from '../engine/segmentation'
import { NumberCell, NumberField, Table } from './parts'

const MAX_ADDRESS = 1_000_000

export function SegmentationView({ config }: { config: SegmentationConfig }) {
  const [segments, setSegments] = useState(config.segments)
  const [chosen, setChosen] = useState(0)
  const [offset, setOffset] = useState(0)
  const segment = segments[chosen]
  const change = (rank: number, value: Partial<Segment>) => setSegments(segments.map((s, i) => (i === rank ? { ...s, ...value } : s)))
  if (!segment) return null
  const physical = translate(segment, offset)
  const shared = overlaps(segments)
  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Traduire une adresse</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Segment" value={chosen} onChange={(event) => setChosen(Number(event.target.value))}>
            {segments.map(({ name }, i) => (
              <option key={name} value={i}>
                {i}, {name}
              </option>
            ))}
          </SelectField>
          <NumberField label="Décalage" value={offset} min={0} max={MAX_ADDRESS} onChange={setOffset} />
        </div>
        <div aria-live="polite" className="max-w-prose space-y-1">
          <p>
            Le décalage doit être plus petit que la limite : {offset} {physical === null ? '≥' : '<'} {segment.limit}.
          </p>
          {physical === null ? (
            <p className="font-semibold text-danger">L’adresse sort du segment : le matériel déclenche une erreur, et rien n’est lu.</p>
          ) : (
            <p className="font-semibold">
              Adresse physique : {segment.base} + {offset} = {physical}
            </p>
          )}
        </div>
      </section>
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
        <section className="min-w-0 space-y-3">
          <h2 className="text-xl font-semibold">Table des segments</h2>
          <Table label="Table des segments" head={['Numéro', 'Segment', 'Base', 'Limite']}>
            {segments.map(({ name, base, limit }, i) => (
              <tr key={name}>
                <td>{i}</td>
                <th scope="row">{name}</th>
                <td>
                  <NumberCell label={`Base de ${name}`} value={base} min={0} max={MAX_ADDRESS} onChange={(value) => change(i, { base: value })} />
                </td>
                <td>
                  <NumberCell label={`Limite de ${name}`} value={limit} min={1} max={MAX_ADDRESS} onChange={(value) => change(i, { limit: value })} />
                </td>
              </tr>
            ))}
          </Table>
          {shared.map(([a, b]) => (
            <p key={`${a}\n${b}`} role="status">
              {a} et {b} se chevauchent : ils partagent des adresses.
            </p>
          ))}
          <p className="max-w-prose text-sm text-soft">Tes essais ne changent pas le visuel enregistré.</p>
          {segments !== config.segments && <Button onClick={() => setSegments(config.segments)}>Revenir aux valeurs enregistrées</Button>}
        </section>
        <section className="min-w-0 space-y-3">
          <h2 className="text-xl font-semibold">Mémoire physique</h2>
          <ol className="max-w-sm">
            {memory(segments).map(({ start, end, name }) => {
              const here = physical !== null && physical >= start && physical < end
              return (
                <li key={start} className="flex gap-3">
                  <span className="w-20 shrink-0 text-right text-sm text-soft tabular-nums">{start}</span>
                  <span
                    // Hauteur selon la taille, mais assez pour lire le nom.
                    style={{ minHeight: `${2.75 + Math.min(3, Math.log10(end - start) * 0.5)}rem` }}
                    className={`flex flex-1 flex-wrap items-center gap-x-3 border border-b-0 px-3 ${
                      here ? 'border-primary bg-primary text-on-primary' : name ? 'border-field bg-hover' : 'border-field text-soft'
                    }`}
                  >
                    {name ?? 'libre'}
                    {here && <strong className="tabular-nums">adresse {physical}</strong>}
                  </span>
                </li>
              )
            })}
            <li className="flex gap-3">
              <span className="w-20 shrink-0 text-right text-sm text-soft tabular-nums">{Math.max(...segments.map((s) => s.base + s.limit))}</span>
              <span className="flex-1 border-t border-field" />
            </li>
          </ol>
        </section>
      </div>
    </div>
  )
}
