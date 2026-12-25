export type Replacement = 'FIFO' | 'LRU' | 'OPT'

export const replacements: { value: Replacement; label: string; rule: string }[] = [
  { value: 'FIFO', label: 'FIFO, la plus ancienne', rule: 'La page chargée depuis le plus longtemps sort.' },
  { value: 'LRU', label: 'LRU, la moins récemment utilisée', rule: 'La page qui n’a pas servi depuis le plus longtemps sort.' },
  { value: 'OPT', label: 'Optimal', rule: 'La page qui servira le plus tard, ou plus jamais, sort. Il faut connaître la suite : cet algorithme sert de repère.' },
]

export interface PagingStep {
  page: number
  /** Contenu de chaque cadre après la demande, nul s'il est vide. */
  frames: (number | null)[]
  fault: boolean
  evicted: number | null
}

export function replacePages(references: number[], count: number, policy: Replacement): PagingStep[] {
  const frames: (number | null)[] = Array<number | null>(count).fill(null)
  const loaded = new Map<number, number>()
  const used = new Map<number, number>()
  return references.map((page, time) => {
    const fault = !frames.includes(page)
    let evicted: number | null = null
    if (fault) {
      let place = frames.indexOf(null)
      if (place < 0) {
        const next = (p: number) => {
          const at = references.indexOf(p, time + 1)
          return at < 0 ? Infinity : at
        }
        // La plus petite valeur sort. À égalité, le premier cadre.
        const rank = (p: number) => (policy === 'FIFO' ? (loaded.get(p) ?? 0) : policy === 'LRU' ? (used.get(p) ?? 0) : -next(p))
        const pages = frames.filter((p) => p !== null)
        evicted = pages.reduce((worst, p) => (rank(p) < rank(worst) ? p : worst))
        place = frames.indexOf(evicted)
      }
      frames[place] = page
      loaded.set(page, time)
    }
    used.set(page, time)
    return { page, frames: [...frames], fault, evicted }
  })
}
