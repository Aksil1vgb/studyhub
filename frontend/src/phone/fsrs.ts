import { addDays, daysBetween } from './days'

/** Même calcul que `Fsrs.java`, vérifié par `server.test.ts` : une carte revient le même jour sur les deux appareils. */

export interface Review {
  /** AAAA-MM-JJ */
  day: string
  /** De 1, à revoir, à 4, facile. */
  grade: number
}

export interface Memory {
  stability: number
  difficulty: number
}

const MAX_DAYS = 365
const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729,
  0.5425, 0.0912, 0.0658, 0.1542,
] as const
const DECAY = -W[20]
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1
const MIN_STABILITY = 0.001

const clampDifficulty = (difficulty: number) => Math.min(Math.max(difficulty, 1), 10)
const initialDifficulty = (grade: number) => W[4] - Math.exp(W[5] * (grade - 1)) + 1

/** `memory` est nulle à la première révision. */
function next(memory: Memory | null, days: number, grade: number): Memory {
  if (!memory) return { stability: W[grade - 1] ?? W[0], difficulty: clampDifficulty(initialDifficulty(grade)) }
  const { stability: s, difficulty: d } = memory
  let stability: number
  if (days === 0) {
    const increase = Math.exp(W[17] * (grade - 3 + W[18])) * Math.pow(s, -W[19])
    stability = s * (grade === 1 ? increase : Math.max(increase, 1))
  } else {
    const recall = Math.pow(1 + (FACTOR * days) / s, DECAY)
    if (grade === 1) {
      stability = Math.min(
        W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - recall) * W[14]),
        s / Math.exp(W[17] * W[18]),
      )
    } else {
      const modifier = grade === 2 ? W[15] : grade === 4 ? W[16] : 1
      stability = s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - recall) * W[10]) - 1) * modifier)
    }
  }
  const change = (-W[6] * (grade - 3) * (10 - d)) / 9
  const difficulty = W[7] * initialDifficulty(4) + (1 - W[7]) * (d + change)
  return { stability: Math.max(stability, MIN_STABILITY), difficulty: clampDifficulty(difficulty) }
}

/** Jours avant la prochaine révision. Une carte oubliée revient le jour même. */
export const interval = ({ stability }: Memory, grade: number) => (grade === 1 ? 0 : Math.min(Math.max(Math.round(stability), 1), MAX_DAYS))

/** Révisions dans l'ordre. Nul s'il n'y en a aucune. */
export function replay(reviews: Review[]): { memory: Memory; dueOn: string } | null {
  let memory: Memory | null = null
  let last = ''
  for (const { day, grade } of reviews) {
    // Une horloge reculée ne doit pas compter comme du temps passé.
    memory = next(memory, last ? Math.max(0, daysBetween(last, day)) : 0, grade)
    last = day > last ? day : last
  }
  const grade = reviews.at(-1)?.grade
  return memory && grade ? { memory, dueOn: addDays(last, interval(memory, grade)) } : null
}
