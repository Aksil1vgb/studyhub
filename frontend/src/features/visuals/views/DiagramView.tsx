import { useMemo } from 'react'
import type { DiagramConfig } from '../../../lib/types'
import { layers, rows } from '../layout'
import NetworkCanvas from '../NetworkCanvas'
import { StepBar, useSteps } from '../Steps'

const size = { width: 184, height: 68 }

export function DiagramView({ config: { nodes, links } }: { config: DiagramConfig }) {
  const steps = useSteps(links.length, true)
  const now = links[steps.index]
  const layout = useMemo(() => {
    const roots = nodes.filter((n) => !links.some((l) => l.to === n && l.from !== n))
    return rows(layers(nodes, roots.length ? roots : nodes.slice(0, 1), links), size)
  }, [nodes, links])
  const complete = steps.index === steps.last
  const visible = links.slice(0, steps.index + 1)
  const known = (name: string) => complete || visible.some((l) => l.from === name || l.to === name)
  return (
    <div className="space-y-4">
      <NetworkCanvas
        description={`Schéma. ${visible.map((l) => `${l.from}, ${l.label || 'relié à'}, ${l.to}`).join('. ')}.`}
        nodes={nodes.filter(known).map((name) => ({ name, tone: now && (name === now.from || name === now.to) && !complete ? 'done' : undefined }))}
        links={visible.map((l) => ({ ...l, tone: l === now && !complete ? 'current' : undefined }))}
        directed
        round={false}
        layout={layout}
      />
      <StepBar steps={steps}>
        {now && (
          <p>
            {now.from}, <span className="text-soft">{now.label || 'relié à'}</span>, {now.to}.
          </p>
        )}
      </StepBar>
    </div>
  )
}
