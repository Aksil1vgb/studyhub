/** Place les nœuds et trace les flèches. Tout est en pixels, avec le centre de chaque nœud pour repère. */
export interface Point {
  x: number
  y: number
}
export interface Box extends Point {
  width: number
  height: number
}
export type Boxes = Record<string, Box>
type Size = Pick<Box, 'width' | 'height'>
interface Link {
  from: string
  to: string
}

/** Rangs par distance au départ. Un nœud inaccessible démarre un nouveau rang, à la suite. */
export function layers(names: string[], starts: string[], links: Link[]): string[][] {
  const seen = new Set<string>()
  const result: string[][] = []
  let current = starts
  while (current.length) {
    for (const name of current) seen.add(name)
    result.push(current)
    current = names.filter((n) => !seen.has(n) && links.some((l) => l.to === n && current.includes(l.from)))
    if (!current.length) current = names.filter((n) => !seen.has(n)).slice(0, 1)
  }
  return result
}

/** Colonnes de gauche à droite. */
export function columns(ranks: string[][], size: (name: string) => Size): Boxes {
  const boxes: Boxes = {}
  let x = 0
  for (const rank of ranks) {
    const width = Math.max(...rank.map((n) => size(n).width))
    rank.forEach((name, i) => {
      boxes[name] = { ...size(name), x: x + width / 2, y: (i - (rank.length - 1) / 2) * 130 }
    })
    x += width + 105
  }
  return boxes
}

/** Lignes de haut en bas, coupées quand elles sont trop longues. */
export function rows(ranks: string[][], size: Size, perRow = 4): Boxes {
  const boxes: Boxes = {}
  const cut = ranks.flatMap((rank) => Array.from({ length: Math.ceil(rank.length / perRow) }, (_, i) => rank.slice(i * perRow, (i + 1) * perRow)))
  cut.forEach((rank, line) =>
    rank.forEach((name, i) => {
      boxes[name] = { ...size, x: (i - (rank.length - 1) / 2) * (size.width + 45), y: line * (size.height + 75) }
    }),
  )
  return boxes
}

export function circle(names: string[], size: (name: string) => Size): Boxes {
  const radius = names.length < 2 ? 0 : Math.max(105, names.length * 30)
  return Object.fromEntries(
    names.map((name, i) => {
      const angle = (2 * Math.PI * i) / names.length - Math.PI / 2
      return [name, { ...size(name), x: Math.cos(angle) * radius * 1.35, y: Math.sin(angle) * radius }]
    }),
  )
}

export interface Arrow {
  path: string
  label: Point
}

/** Distance du centre au bord, dans cette direction. Une forme ronde est traitée comme une ellipse. */
function reach({ width, height }: Size, dx: number, dy: number, round: boolean): number {
  const [a, b] = [width / 2, height / 2]
  const length = Math.hypot(dx, dy) || 1
  const [ux, uy] = [Math.abs(dx / length), Math.abs(dy / length)]
  return round ? 1 / Math.hypot(ux / a, uy / b) : Math.min(ux ? a / ux : Infinity, uy ? b / uy : Infinity)
}

const at = (a: Point, c: Point, b: Point, t: number): Point => ({
  x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * c.x + t * t * b.x,
  y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * c.y + t * t * b.y,
})
const samples = Array.from({ length: 19 }, (_, i) => (i + 1) / 20)

/** Une flèche par lien, dans l'ordre. Elle se courbe pour éviter les autres nœuds et la flèche de sens contraire. */
export function arrows(boxes: Boxes, links: Link[], round: boolean): (Arrow | null)[] {
  const labels: Point[] = []
  return links.map(({ from, to }) => {
    const [a, b] = [boxes[from], boxes[to]]
    if (!a || !b) return null
    if (from === to) {
      const top = a.y - a.height / 2
      const label = { x: a.x, y: top - 34 }
      labels.push(label)
      return { path: `M ${a.x - 11} ${top + 3} C ${a.x - 34} ${top - 44}, ${a.x + 34} ${top - 44}, ${a.x + 11} ${top + 1}`, label }
    }
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const length = Math.hypot(dx, dy) || 1
    const opposite = links.some((l) => l.from === to && l.to === from)
    const others = Object.entries(boxes).filter(([name]) => name !== from && name !== to).map(([, box]) => box)
    const bends = opposite ? [44, 90, 150, 220, 300] : [0, 60, -60, 120, -120, 190, -190, 270, -270]
    const control = (bend: number) => ({ x: (a.x + b.x) / 2 - (dy / length) * bend, y: (a.y + b.y) / 2 + (dx / length) * bend })
    const free = (bend: number) => {
      const c = control(bend)
      return samples.every((t) => {
        const p = at(a, c, b, t)
        return others.every((o) => Math.abs(p.x - o.x) > o.width / 2 + 8 || Math.abs(p.y - o.y) > o.height / 2 + 8)
      })
    }
    const c = control(bends.find(free) ?? bends[0] ?? 0)
    const edge = (box: Box, gap: number) => {
      const [ex, ey] = [c.x - box.x, c.y - box.y]
      const distance = Math.hypot(ex, ey) || 1
      const r = reach(box, ex, ey, round) + gap
      return { x: box.x + (ex / distance) * r, y: box.y + (ey / distance) * r }
    }
    const [start, end] = [edge(a, 1), edge(b, 3)]
    const clear = (p: Point) => labels.every((l) => Math.hypot(l.x - p.x, l.y - p.y) > 26)
    const label = [0.5, 0.4, 0.6, 0.3, 0.7].map((t) => at(start, c, end, t)).find(clear) ?? at(start, c, end, 0.5)
    labels.push(label)
    return { path: `M ${start.x} ${start.y} Q ${c.x} ${c.y} ${end.x} ${end.y}`, label }
  })
}
