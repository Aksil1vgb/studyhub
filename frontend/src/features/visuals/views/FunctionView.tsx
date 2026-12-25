import { useId, useMemo, useState } from 'react'
import type { FunctionConfig } from '../../../lib/types'
import { parse, type Evaluate } from '../engine/expression'

const [WIDTH, HEIGHT, LEFT, BOTTOM] = [760, 380, 52, 28]
const SAMPLES = 400
const colors = ['var(--bleu)', 'var(--orange)', 'var(--vert)']
const dashes = [undefined, '9 5', '2 5']
const format = (value: number) => (Number.isFinite(value) ? value.toLocaleString('fr-FR', { maximumSignificantDigits: 4 }) : 'non définie')

export function FunctionView({ config }: { config: FunctionConfig }) {
  const read = useMemo((): Evaluate[] | string => {
    try {
      return config.expressions.map((e) => parse(e, config.parameters.map((p) => p.name)))
    } catch (error) {
      return error instanceof Error ? error.message : 'Fonction illisible.'
    }
  }, [config])
  if (typeof read === 'string') {
    return (
      <p role="alert" className="text-danger">
        {read} Corrige-la avec « Modifier ».
      </p>
    )
  }
  return <Plot config={config} functions={read} />
}

function Plot({ config, functions }: { config: FunctionConfig; functions: Evaluate[] }) {
  const { from, to, expressions, parameters } = config
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries(parameters.map((p) => [p.name, p.value])))
  const [x, setX] = useState((from + to) / 2)
  const [low, high] = useMemo(() => scale(config, functions), [config, functions])
  const clip = useId()
  const px = (value: number) => LEFT + ((value - from) / (to - from)) * (WIDTH - LEFT - 8)
  const py = (value: number) => 8 + ((high - value) / (high - low)) * (HEIGHT - BOTTOM - 8)
  const at = functions.map((f) => f({ ...values, x }))

  return (
    <div className="space-y-6">
      <figure className="space-y-2">
        <ul className="flex flex-wrap gap-x-6 gap-y-1">
          {expressions.map((expression, i) => (
            <li key={i} className="flex items-center gap-2">
              <svg aria-hidden width="28" height="4">
                <path d="M 0 2 H 28" stroke={colors[i]} strokeWidth="3" strokeDasharray={dashes[i]} />
              </svg>
              <span className="font-mono">{expression}</span>
            </li>
          ))}
        </ul>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={`Courbe de ${expressions.join(' et ')} pour x de ${format(from)} à ${format(to)}`}
          className="w-full"
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            const position = ((event.clientX - box.left) / box.width) * WIDTH
            const next = from + ((position - LEFT) / (WIDTH - LEFT - 8)) * (to - from)
            if (next >= from && next <= to) setX(next)
          }}
        >
          <clipPath id={clip}>
            <rect x={LEFT} y={8} width={WIDTH - LEFT - 8} height={HEIGHT - BOTTOM - 8} />
          </clipPath>
          {ticks(from, to).map((t) => (
            <g key={t}>
              <path d={`M ${px(t)} 8 V ${HEIGHT - BOTTOM}`} stroke={t === 0 ? 'var(--field)' : 'var(--line)'} strokeWidth={t === 0 ? 1.5 : 1} />
              <text x={px(t)} y={HEIGHT - 8} textAnchor="middle" fontSize="13" fill="var(--soft)">
                {format(t)}
              </text>
            </g>
          ))}
          {ticks(low, high).map((t) => (
            <g key={t}>
              <path d={`M ${LEFT} ${py(t)} H ${WIDTH - 8}`} stroke={t === 0 ? 'var(--field)' : 'var(--line)'} strokeWidth={t === 0 ? 1.5 : 1} />
              <text x={LEFT - 8} y={py(t) + 4} textAnchor="end" fontSize="13" fill="var(--soft)">
                {format(t)}
              </text>
            </g>
          ))}
          <g clipPath={`url(#${clip})`} fill="none">
            {functions.map((f, i) => (
              <path key={i} d={curve(f, values, from, to, high - low, px, py)} stroke={colors[i]} strokeWidth="2.5" strokeDasharray={dashes[i]} strokeLinejoin="round" />
            ))}
            <path d={`M ${px(x)} 8 V ${HEIGHT - BOTTOM}`} stroke="var(--soft)" strokeDasharray="3 4" />
            {at.map((y, i) => Number.isFinite(y) && <circle key={i} cx={px(x)} cy={py(y)} r="5" fill={colors[i]} stroke="var(--page)" strokeWidth="2" />)}
          </g>
        </svg>
      </figure>
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <Slider label="x" min={from} max={to} value={x} onChange={setX} />
        {parameters.map(({ name, min, max }) => (
          <Slider key={name} label={name} min={min} max={max} value={values[name] ?? min} onChange={(value) => setValues({ ...values, [name]: value })} />
        ))}
      </div>
      <ul aria-label="Valeurs lues" className="space-y-1">
        {expressions.map((expression, i) => (
          <li key={i}>
            Pour x = {format(x)}, <span className="font-mono">{expression}</span> vaut <strong className="tabular-nums">{format(at[i] ?? NaN)}</strong>.
          </li>
        ))}
      </ul>
    </div>
  )
}

function Slider({ label, min, max, value, onChange }: { label: string; min: number; max: number; value: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="font-medium">{label}</span> <span className="tabular-nums">= {format(value)}</span>
      <input type="range" min={min} max={max} step={(max - min) / 200} value={value} onChange={(event) => onChange(event.target.valueAsNumber)} className="mt-1 block w-full accent-primary" />
    </label>
  )
}

/**
 * Hauteurs à montrer. Elles tiennent compte des valeurs extrêmes de chaque paramètre : l'échelle ne bouge pas pendant
 * qu'on le change, sinon l'effet ne se verrait pas. Les plus grandes valeurs sont ignorées, à cause des asymptotes.
 */
function scale({ parameters, from, to }: FunctionConfig, functions: Evaluate[]): [number, number] {
  let cases: Record<string, number>[] = [{}]
  for (const { name, min, max, value } of parameters) cases = cases.flatMap((c) => [min, value, max].map((v) => ({ ...c, [name]: v })))
  const seen = cases
    .flatMap((c) => functions.flatMap((f) => Array.from({ length: 61 }, (_, i) => f({ ...c, x: from + ((to - from) * i) / 60 }))))
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  const quantile = (q: number) => seen[Math.round(q * (seen.length - 1))] ?? 0
  const [min, max, inner] = [quantile(0), quantile(1), quantile(0.95) - quantile(0.05)]
  const [low, high] = max - min > 8 * inner && inner > 0 ? [quantile(0.05) - inner / 4, quantile(0.95) + inner / 4] : [min, max]
  const margin = (high - low) * 0.06 || Math.abs(high) || 1
  return [low - margin, high + margin]
}

function ticks(from: number, to: number): number[] {
  const raw = (to - from) / 7
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power
  const first = Math.ceil(from / step)
  return Array.from({ length: Math.floor(to / step) - first + 1 }, (_, i) => (first + i) * step || 0)
}

function curve(f: Evaluate, values: Record<string, number>, from: number, to: number, range: number, px: (x: number) => number, py: (y: number) => number): string {
  let path = ''
  let previous = NaN
  for (let i = 0; i <= SAMPLES; i++) {
    const x = from + ((to - from) * i) / SAMPLES
    const y = f({ ...values, x })
    // Un saut plus grand que le dessin est une asymptote : on ne relie pas les deux côtés.
    const joined = Number.isFinite(previous) && Math.abs(y - previous) < range
    if (Number.isFinite(y)) path += `${joined ? 'L' : 'M'} ${px(x).toFixed(1)} ${Math.max(-1e4, Math.min(1e4, py(y))).toFixed(1)} `
    previous = y
  }
  return path
}
