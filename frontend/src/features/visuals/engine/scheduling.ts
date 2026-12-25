import type { SchedulingConfig } from '../../../lib/types'

export type Policy = 'FCFS' | 'SJF' | 'SRTF' | 'RR'

export const policies: { value: Policy; label: string; rule: string }[] = [
  { value: 'FCFS', label: 'FCFS, premier arrivé', rule: 'Le premier arrivé garde le processeur jusqu’à la fin.' },
  { value: 'SJF', label: 'SJF, plus court d’abord', rule: 'Quand le processeur se libère, le processus prêt le plus court passe, jusqu’à la fin.' },
  { value: 'SRTF', label: 'SRTF, plus court temps restant', rule: 'À chaque instant, le processus auquel il reste le moins de temps passe. Un nouvel arrivé peut interrompre.' },
  { value: 'RR', label: 'Tourniquet (Round Robin)', rule: 'Chacun passe à son tour, pendant un quantum au plus. Un processus qui arrive à l’instant où un autre est interrompu passe devant lui dans la file.' },
]

export interface Slice {
  /** Nul quand le processeur attend. */
  name: string | null
  start: number
  end: number
}

export interface Schedule {
  slices: Slice[]
  rows: { name: string; arrival: number; duration: number; end: number; turnaround: number; waiting: number }[]
  meanWaiting: number
  meanTurnaround: number
}

/** À égalité, l'arrivée la plus ancienne passe, puis l'ordre de la liste. */
export function schedule({ processes, quantum }: Pick<SchedulingConfig, 'processes' | 'quantum'>, policy: Policy): Schedule {
  const tasks = processes.map((p, rank) => ({ ...p, rank, left: p.duration, end: 0 })).sort((a, b) => a.arrival - b.arrival || a.rank - b.rank)
  const slices: Slice[] = []
  const add = (name: string | null, start: number, end: number) => {
    const last = slices.at(-1)
    // Le tourniquet garde ses coupures : on voit alors chaque quantum.
    if (last && last.name === name && policy !== 'RR') last.end = end
    else slices.push({ name, start, end })
  }
  const coming = [...tasks]
  const ready: typeof tasks = []
  let time = 0
  const arrive = () => {
    while (coming[0] && coming[0].arrival <= time) ready.push(...coming.splice(0, 1))
  }
  for (arrive(); coming.length || ready.length; arrive()) {
    if (!ready.length) {
      const next = coming[0]?.arrival ?? time
      add(null, time, next)
      time = next
      continue
    }
    const key = (t: (typeof tasks)[number]) => (policy === 'SJF' || policy === 'SRTF' ? t.left : 0)
    let best = 0
    if (policy !== 'RR') ready.forEach((t, i) => {
      const chosen = ready[best]
      if (chosen && (key(t) - key(chosen) || t.arrival - chosen.arrival || t.rank - chosen.rank) < 0) best = i
    })
    const [task] = ready.splice(best, 1)
    if (!task) break
    const length = policy === 'RR' ? Math.min(quantum, task.left) : policy === 'SRTF' ? 1 : task.left
    add(task.name, time, time + length)
    time += length
    task.left -= length
    if (task.left > 0) {
      arrive()
      ready.push(task)
    } else task.end = time
  }
  const rows = [...tasks].sort((a, b) => a.rank - b.rank).map(({ name, arrival, duration, end }) => ({
    name, arrival, duration, end, turnaround: end - arrival, waiting: end - arrival - duration,
  }))
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / (values.length || 1)
  return { slices, rows, meanWaiting: mean(rows.map((r) => r.waiting)), meanTurnaround: mean(rows.map((r) => r.turnaround)) }
}
