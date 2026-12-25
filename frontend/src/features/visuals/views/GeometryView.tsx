import { useId, useMemo, useState, type PointerEvent } from 'react'
import { Button } from '../../../components/Button'
import type { GeometryConfig } from '../../../lib/types'
import { angle, area, crosses, distance, line, perimeter, type Position } from '../engine/geometry'
import { Table } from './parts'

const [WIDTH, HEIGHT] = [760, 460]
type Point = GeometryConfig['points'][number]
type Figure = GeometryConfig['figures'][number]
const format = (value: number) => (Math.abs(value) < 1e-9 ? 0 : value).toLocaleString('fr-FR', { maximumFractionDigits: 2 })

/** Partie du plan montrée, avec la même échelle sur les deux axes. Elle ne bouge pas pendant qu'on déplace un point. */
function frame({ points, figures }: GeometryConfig) {
  const at = (name: string) => points.find((p) => p.name === name)
  const seen: Position[] = [...points]
  for (const { shape, points: names } of figures) {
    const [center, edge] = names.map(at)
    if (shape !== 'CIRCLE' || !center || !edge) continue
    const radius = distance(center, edge)
    seen.push({ x: center.x - radius, y: center.y - radius }, { x: center.x + radius, y: center.y + radius })
  }
  const range = (values: number[]) => [Math.min(...values), Math.max(...values)] as const
  const [[left, right], [low, high]] = [range(seen.map((p) => p.x)), range(seen.map((p) => p.y))]
  // Assez de marge pour déplacer les points.
  const unit = Math.max((right - left || 2) / WIDTH, (high - low || 2) / HEIGHT) * 1.5
  const step = niceStep(unit * 90)
  const center = { x: (left + right) / 2, y: (low + high) / 2 }
  return { unit, step, left: center.x - (unit * WIDTH) / 2, top: center.y + (unit * HEIGHT) / 2 }
}

function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw))
  return ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power
}

export function GeometryView({ config }: { config: GeometryConfig }) {
  const [points, setPoints] = useState(config.points)
  const [held, setHeld] = useState<string | null>(null)
  const arrow = useId()
  const view = useMemo(() => frame(config), [config])
  const px = (x: number) => (x - view.left) / view.unit
  const py = (y: number) => (view.top - y) / view.unit
  const move = (name: string, to: Partial<Position>) => setPoints((list) => list.map((p) => (p.name === name ? { ...p, ...to } : p)))
  const named = (names: string[]) => names.flatMap((name) => points.find((p) => p.name === name) ?? [])

  function drag(event: PointerEvent<SVGSVGElement>) {
    if (!held) return
    const box = event.currentTarget.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * WIDTH * view.unit + view.left
    const y = view.top - Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)) * HEIGHT * view.unit
    // Un dixième de graduation : on retrouve facilement une valeur ronde.
    const snap = (value: number) => Number((Math.round(value / (view.step / 10)) * (view.step / 10)).toFixed(6))
    move(held, { x: snap(x), y: snap(y) })
  }

  const ticks = (from: number, length: number) => {
    const first = Math.ceil(from / view.step)
    return Array.from({ length: Math.floor((from + length) / view.step) - first + 1 }, (_, i) => (first + i) * view.step || 0)
  }

  return (
    <div className="space-y-8">
      <figure className="space-y-2">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={`Figure. ${points.map((p) => `${p.name} (${format(p.x)} ; ${format(p.y)})`).join(', ')}.`}
          className="w-full touch-pan-y rounded-lg border border-line select-none"
          onPointerMove={drag}
          onPointerUp={() => setHeld(null)}
          onPointerCancel={() => setHeld(null)}
        >
          <marker id={arrow} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--primary)" />
          </marker>
          {ticks(view.left, view.unit * WIDTH).map((x) => (
            <g key={`x${x}`}>
              <path d={`M ${px(x)} 0 V ${HEIGHT}`} stroke={x === 0 ? 'var(--field)' : 'var(--line)'} strokeWidth={x === 0 ? 1.5 : 1} />
              <text x={px(x) + 4} y={HEIGHT - 6} fontSize="13" fill="var(--soft)">
                {format(x)}
              </text>
            </g>
          ))}
          {ticks(view.top - view.unit * HEIGHT, view.unit * HEIGHT).map((y) => (
            <g key={`y${y}`}>
              <path d={`M 0 ${py(y)} H ${WIDTH}`} stroke={y === 0 ? 'var(--field)' : 'var(--line)'} strokeWidth={y === 0 ? 1.5 : 1} />
              <text x="4" y={py(y) - 4} fontSize="13" fill="var(--soft)">
                {format(y)}
              </text>
            </g>
          ))}
          <g stroke="var(--primary)" strokeWidth="2.5" fill="none" strokeLinejoin="round">
            {config.figures.map((figure, i) => (
              <Drawn key={i} figure={figure} points={named(figure.points).map((p) => ({ x: px(p.x), y: py(p.y) }))} arrow={arrow} />
            ))}
          </g>
          {points.map((p) => (
            <g
              key={p.name}
              className="cursor-grab touch-none"
              onPointerDown={(event) => {
                event.preventDefault()
                event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId)
                setHeld(p.name)
              }}
            >
              {/* Zone invisible, assez large pour un doigt. */}
              <circle cx={px(p.x)} cy={py(p.y)} r="24" fill="transparent" />
              <circle cx={px(p.x)} cy={py(p.y)} r="7" fill={held === p.name ? 'var(--primary)' : 'var(--page)'} stroke="var(--primary)" strokeWidth="3" />
              <text x={px(p.x) + 12} y={py(p.y) - 12} fontSize="18" fontWeight="600" fill="var(--ink)" stroke="var(--page)" strokeWidth="4" paintOrder="stroke">
                {p.name}
              </text>
            </g>
          ))}
        </svg>
        <figcaption className="text-sm text-soft">Déplace un point, ou écris ses coordonnées plus bas. Le visuel enregistré ne change pas.</figcaption>
      </figure>
      {config.figures.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Mesures</h2>
          <ul className="space-y-2">
            {config.figures.map((figure, i) => (
              <li key={i}>
                <Measures figure={figure} points={named(figure.points)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Coordonnées</h2>
        <Table label="Coordonnées" head={['Point', 'x', 'y']}>
          {points.map((p) => (
            <tr key={p.name}>
              <th scope="row">{p.name}</th>
              {(['x', 'y'] as const).map((axis) => (
                <td key={axis}>
                  <Coordinate label={`${axis} de ${p.name}`} value={p[axis]} onChange={(value) => move(p.name, { [axis]: value })} />
                </td>
              ))}
            </tr>
          ))}
        </Table>
        {points !== config.points && <Button onClick={() => setPoints(config.points)}>Revenir à la figure enregistrée</Button>}
      </section>
    </div>
  )
}

/** Une saisie incomplète, comme « - », reste affichée sans déplacer le point. */
function Coordinate({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [typed, setTyped] = useState({ text: String(value), value })
  return (
    <input
      type="number"
      step="any"
      min={-1000}
      max={1000}
      aria-label={label}
      className="w-24 rounded-md border border-field bg-page px-2 py-1.5 invalid:border-danger"
      value={typed.value === value ? typed.text : String(value)}
      onChange={(event) => {
        const next = event.target.valueAsNumber
        const valid = Number.isFinite(next) && Math.abs(next) <= 1000
        setTyped({ text: event.target.value, value: valid ? next : value })
        if (valid) onChange(next)
      }}
    />
  )
}

function Drawn({ figure: { shape }, points, arrow }: { figure: Figure; points: Position[]; arrow: string }) {
  const [a, b] = points
  if (!a || !b) return null
  if (shape === 'POLYGON') return <polygon points={points.map((p) => `${p.x},${p.y}`).join(' ')} fill="color-mix(in oklab, var(--primary) 14%, transparent)" />
  if (shape === 'CIRCLE') return <circle cx={a.x} cy={a.y} r={distance(a, b)} />
  if (shape === 'LINE') {
    // Prolongée des deux côtés, bien au-delà du dessin.
    const far = (2 * (WIDTH + HEIGHT)) / (distance(a, b) || 1)
    const [dx, dy] = [(b.x - a.x) * far, (b.y - a.y) * far]
    return <path d={`M ${a.x - dx} ${a.y - dy} L ${a.x + dx} ${a.y + dy}`} />
  }
  return <path d={`M ${a.x} ${a.y} L ${b.x} ${b.y}`} markerEnd={shape === 'VECTOR' ? `url(#${arrow})` : undefined} />
}

function equation(a: Point, b: Point): string {
  const found = line(a, b)
  if (!found) return 'les deux points sont confondus'
  if (found.slope === null) return `x = ${format(found.at)}`
  const slope = Math.abs(found.slope) < 0.005 ? '' : Math.abs(found.slope - 1) < 1e-9 ? 'x' : Math.abs(found.slope + 1) < 1e-9 ? '−x' : `${format(found.slope)}x`
  if (!slope) return `y = ${format(found.at)}`
  return `y = ${slope}${Math.abs(found.at) < 0.005 ? '' : ` ${found.at < 0 ? '−' : '+'} ${format(Math.abs(found.at))}`}`
}

function Measures({ figure: { shape }, points }: { figure: Figure; points: Point[] }) {
  const [a, b] = points
  if (!a || !b) return null
  const name = points.map((p) => p.name).join('')
  switch (shape) {
    case 'SEGMENT':
      return <>Segment {name} : longueur {format(distance(a, b))}</>
    case 'LINE':
      return <>Droite ({name}) : {equation(a, b)}</>
    case 'VECTOR':
      return (
        <>
          Vecteur {name} : coordonnées ({format(b.x - a.x)} ; {format(b.y - a.y)}), norme {format(distance(a, b))}
        </>
      )
    case 'CIRCLE': {
      const radius = distance(a, b)
      return (
        <>
          Cercle de centre {a.name} passant par {b.name} : rayon {format(radius)}, périmètre {format(2 * Math.PI * radius)}, aire {format(Math.PI * radius ** 2)}
        </>
      )
    }
    case 'POLYGON': {
      const angles = points.length === 3 && points.map((p, i) => ({ name: p.name, value: angle(p, points[(i + 1) % 3] ?? p, points[(i + 2) % 3] ?? p) }))
      return (
        <>
          {points.length === 3 ? 'Triangle' : 'Polygone'} {name} : périmètre {format(perimeter(points))}
          {crosses(points) ? ', ses côtés se croisent, donc pas d’aire simple' : `, aire ${format(area(points))}`}
          {angles && <span className="block text-soft">Angles : {angles.map((g) => `${g.name} ${g.value === null ? 'non défini' : `${format(g.value)}°`}`).join(', ')}</span>}
        </>
      )
    }
  }
}
