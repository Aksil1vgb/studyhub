import { decimal } from '../../lib/format'
import { percent } from './progress'

/** Réussite constatée : les nombres d'abord, la barre les illustre. */
export function Rate({ label, points, total, unit }: { label: string; points: number; total: number; unit: string }) {
  return (
    <li>
      <p className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 wrap-anywhere">{label}</span>
        <span className="font-medium whitespace-nowrap tabular-nums">{percent(points, total)}</span>
      </p>
      <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-hover">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${(100 * points) / total}%` }} />
      </span>
      <p className="mt-1 text-sm text-soft">
        {decimal(points)} sur {total} {unit}
      </p>
    </li>
  )
}
