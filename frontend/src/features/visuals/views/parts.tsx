import { useState, type ChangeEvent, type ReactNode } from 'react'
import { TextField } from '../../../components/Field'

/** Tableau qui défile dans sa largeur sur un petit écran. */
export function Table({ label, head, children }: { label: string; head: ReactNode[]; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto">
      <table className="text-left tabular-nums [&_:is(td,th)]:border-b [&_:is(td,th)]:border-line [&_:is(td,th)]:py-2 [&_:is(td,th)]:pr-6 [&_th]:font-medium">
        <thead>
          <tr className="text-soft">
            {head.map((cell, i) => (
              <th key={i} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

interface NumberProps {
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}

/** Texte en cours de saisie : vide ou hors limites, il reste affiché mais ne change pas la valeur. */
function useNumber({ value, min, max, onChange }: NumberProps) {
  const [typed, setTyped] = useState({ text: String(value), value })
  return {
    type: 'number',
    min,
    max,
    value: typed.value === value ? typed.text : String(value),
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const next = event.target.valueAsNumber
      const valid = Number.isInteger(next) && next >= min && next <= max
      setTyped({ text: event.target.value, value: valid ? next : value })
      if (valid) onChange(next)
    },
  }
}

export function NumberField({ label, ...props }: NumberProps & { label: string }) {
  return <TextField label={label} {...useNumber(props)} />
}

/** Dans un tableau, dont les en-têtes tiennent lieu d'étiquette visible. */
export function NumberCell({ label, ...props }: NumberProps & { label: string }) {
  return <input aria-label={label} className="w-20 rounded-md border border-field bg-page px-2 py-1.5 invalid:border-danger" {...useNumber(props)} />
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p>
      <span className="text-soft">{label} : </span>
      {children}
    </p>
  )
}

export const listed = (names: string[]) => (names.length ? names.join(', ') : 'aucun')
