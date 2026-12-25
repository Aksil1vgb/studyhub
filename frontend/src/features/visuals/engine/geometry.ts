export interface Position {
  x: number
  y: number
}

export const distance = (a: Position, b: Position) => Math.hypot(b.x - a.x, b.y - a.y)

/** Aire d'un polygone, par la formule du lacet. Faux si ses côtés se croisent : voir {@link crosses}. */
export function area(points: Position[]): number {
  return Math.abs(sides(points).reduce((sum, [a, b]) => sum + a.x * b.y - b.x * a.y, 0)) / 2
}

export function sides(points: Position[]): [Position, Position][] {
  return points.map((p, i) => [p, points[(i + 1) % points.length] ?? p])
}

export const perimeter = (points: Position[]) => sides(points).reduce((sum, [a, b]) => sum + distance(a, b), 0)

/** Angle en degrés au point `at`, entre 0 et 180. Nul si deux points sont confondus. */
export function angle(at: Position, a: Position, b: Position): number | null {
  const [u, v] = [{ x: a.x - at.x, y: a.y - at.y }, { x: b.x - at.x, y: b.y - at.y }]
  const lengths = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)
  if (!lengths) return null
  return (Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / lengths))) * 180) / Math.PI
}

const turn = (a: Position, b: Position, c: Position) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))

/** Vrai si deux côtés qui ne se suivent pas se coupent. */
export function crosses(points: Position[]): boolean {
  const all = sides(points)
  return all.some(([a, b], i) =>
    all.some(([c, d], j) => j > i + 1 && (i > 0 || j < all.length - 1) && turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0),
  )
}

/** Droite par deux points : `slope` est nul si elle est verticale, et `at` vaut alors son abscisse. Sinon `at` est l'ordonnée à l'origine. */
export function line(a: Position, b: Position): { slope: number | null; at: number } | null {
  if (a.x === b.x) return a.y === b.y ? null : { slope: null, at: a.x }
  const slope = (b.y - a.y) / (b.x - a.x)
  return { slope, at: a.y - slope * a.x }
}
