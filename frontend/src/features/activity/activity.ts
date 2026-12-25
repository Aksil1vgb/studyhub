import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from '../../lib/api'
import { localDay } from '../../lib/format'
import type { StudyTime } from '../../lib/types'

const activityKey = ['activity'] as const

/** Sans action pendant ce temps, on considère que l'utilisateur est parti. */
const IDLE_MS = 5 * 60_000
const SEND_EVERY_SECONDS = 30
const signs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const

/** Compte le temps passé sur un cours, seulement si la page est visible et l'utilisateur actif. */
export function useStudyTime(courseId: string) {
  const client = useQueryClient()
  useEffect(() => {
    let lastSign = Date.now()
    let seconds = 0

    const send = () => {
      if (seconds === 0) return
      const sent = seconds
      seconds = 0
      api('POST', '/activity', { courseId, day: localDay(new Date()), seconds: sent }).then(
        () => client.invalidateQueries({ queryKey: activityKey }),
        // Perdre quelques secondes de mesure ne doit pas gêner la lecture.
        () => undefined,
      )
    }
    const tick = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastSign < IDLE_MS) seconds++
      if (seconds >= SEND_EVERY_SECONDS) send()
    }
    const sign = () => {
      lastSign = Date.now()
    }
    const hide = () => document.visibilityState === 'hidden' && send()

    const timer = setInterval(tick, 1000)
    signs.forEach((name) => window.addEventListener(name, sign, { passive: true }))
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearInterval(timer)
      signs.forEach((name) => window.removeEventListener(name, sign))
      document.removeEventListener('visibilitychange', hide)
      send()
    }
  }, [courseId, client])
}

export function useActivity(since: string) {
  return useQuery({ queryKey: [...activityKey, since], queryFn: () => api<StudyTime[]>('GET', `/activity?since=${since}`) })
}

/** Les `n` derniers jours, d'il y a `n - 1` jours à aujourd'hui, au format AAAA-MM-JJ. */
export function lastDays(n: number, today: Date): string[] {
  return Array.from({ length: n }, (_, i) => localDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (n - 1 - i))))
}
