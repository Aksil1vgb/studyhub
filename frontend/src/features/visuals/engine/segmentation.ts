import type { SegmentationConfig } from '../../../lib/types'

export type Segment = SegmentationConfig['segments'][number]

/** Adresse physique, ou nulle si le décalage sort du segment. */
export const translate = ({ base, limit }: Segment, offset: number) => (offset >= 0 && offset < limit ? base + offset : null)

/** Paires de segments qui occupent les mêmes adresses. */
export const overlaps = (segments: Segment[]) =>
  segments.flatMap((a, i) => segments.slice(i + 1).flatMap((b) => (a.base < b.base + b.limit && b.base < a.base + a.limit ? [[a.name, b.name] as const] : [])))

export interface Zone {
  start: number
  end: number
  name: string | null
}

/** Mémoire de 0 à la fin du dernier segment, trous compris. Un segment recouvert commence là où le précédent finit. */
export function memory(segments: Segment[]): Zone[] {
  const zones: Zone[] = []
  let at = 0
  for (const { name, base, limit } of segments.toSorted((a, b) => a.base - b.base)) {
    if (base > at) zones.push({ start: at, end: base, name: null })
    const start = Math.max(at, base)
    if (base + limit > start) zones.push({ start, end: base + limit, name })
    at = Math.max(at, base + limit)
  }
  return zones
}
