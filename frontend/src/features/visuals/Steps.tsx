import { ChevronLeft, ChevronRight, Pause, Play, SkipBack } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '../../components/Button'

const PACE_MS = 1300

export interface Steps {
  index: number
  last: number
  playing: boolean
  go: (index: number) => void
  play: () => void
  pause: () => void
}

/** Avancement dans une suite d'étapes. `atEnd` : montre d'abord le résultat complet. */
export function useSteps(count: number, atEnd = false): Steps {
  const last = Math.max(0, count - 1)
  const [chosen, setChosen] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const index = Math.min(chosen ?? (atEnd ? last : 0), last)
  const running = playing && index < last

  useEffect(() => {
    if (!running) return
    const timer = setTimeout(() => setChosen(index + 1), PACE_MS)
    return () => clearTimeout(timer)
  }, [running, index])

  return {
    index,
    last,
    playing: running,
    go: (next) => {
      setPlaying(false)
      setChosen(Math.max(0, next))
    },
    play: () => {
      if (index === last) setChosen(0)
      setPlaying(true)
    },
    pause: () => setPlaying(false),
  }
}

/** Commandes d'une suite d'étapes, avec l'explication de l'étape montrée. */
export function StepBar({ steps, children }: { steps: Steps; children?: ReactNode }) {
  const { index, last, playing, go } = steps
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button aria-label="Revenir au début" disabled={index === 0} onClick={() => go(0)}>
          <SkipBack size={18} aria-hidden />
        </Button>
        <Button aria-label="Étape précédente" disabled={index === 0} onClick={() => go(index - 1)}>
          <ChevronLeft size={18} aria-hidden />
        </Button>
        <Button aria-label="Étape suivante" disabled={index === last} onClick={() => go(index + 1)}>
          <ChevronRight size={18} aria-hidden />
        </Button>
        <Button disabled={last === 0} onClick={playing ? steps.pause : steps.play}>
          {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
          {playing ? 'Pause' : 'Dérouler'}
        </Button>
        <span className="ml-1 text-sm text-soft tabular-nums">
          Étape {index + 1} sur {last + 1}
        </span>
      </div>
      {children && (
        <div aria-live="polite" className="min-h-13 max-w-prose">
          {children}
        </div>
      )}
    </div>
  )
}
