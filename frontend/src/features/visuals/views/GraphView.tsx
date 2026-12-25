import { useMemo, useState } from 'react'
import { SelectField } from '../../../components/Field'
import type { GraphConfig } from '../../../lib/types'
import { algorithms, explore, refusal, type Algorithm } from '../engine/graph'
import { circle } from '../layout'
import NetworkCanvas from '../NetworkCanvas'
import { StepBar, useSteps } from '../Steps'
import { Fact, listed } from './parts'

const size = (name: string) => ({ width: Math.max(50, name.length * 9 + 24), height: 50 })
const waitingLabel: Partial<Record<Algorithm, string>> = { bfs: 'File', dfs: 'Pile des appels', dijkstra: 'En attente' }

export function GraphView({ config }: { config: GraphConfig }) {
  const weighted = config.edges.some((e) => e.weight !== null)
  const [algorithm, setAlgorithm] = useState<Algorithm>(weighted ? 'dijkstra' : 'bfs')
  const [start, setStart] = useState(config.nodes[0] ?? '')
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Algorithme" value={algorithm} onChange={(event) => setAlgorithm(event.target.value as Algorithm)}>
          {algorithms.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {algorithm !== 'kruskal' && (
          <SelectField label="Sommet de départ" value={start} onChange={(event) => setStart(event.target.value)}>
            {config.nodes.map((node) => (
              <option key={node}>{node}</option>
            ))}
          </SelectField>
        )}
      </div>
      <Run key={`${algorithm} ${start}`} config={config} algorithm={algorithm} start={start} weighted={weighted} />
    </div>
  )
}

function Run({ config, algorithm, start, weighted }: { config: GraphConfig; algorithm: Algorithm; start: string; weighted: boolean }) {
  const refused = refusal(config, algorithm)
  const stages = useMemo(() => (refused ? [] : explore(config, algorithm, start)), [config, algorithm, start, refused])
  const steps = useSteps(stages.length)
  const step = stages[steps.index]
  const layout = useMemo(() => circle(config.nodes, size), [config])
  const { nodes, edges, directed } = config
  return (
    <div className="space-y-4">
      <NetworkCanvas
        description={`Graphe ${directed ? 'orienté' : 'non orienté'}. Sommets : ${nodes.join(', ')}. Arêtes : ${edges.map((e) => `${e.from} vers ${e.to}${e.weight === null ? '' : `, poids ${e.weight}`}`).join(' ; ')}.`}
        nodes={nodes.map((name) => ({
          name,
          tone: name === step?.current ? 'current' : step?.done.includes(name) ? 'done' : undefined,
          note: step?.distances && String(step.distances[name] ?? '∞'),
        }))}
        links={edges.map(({ from, to, weight }, i) => ({
          from,
          to,
          label: weight === null ? '' : String(weight),
          tone: i === step?.edge ? 'current' : step?.edges.includes(i) ? 'done' : undefined,
        }))}
        directed={directed}
        round
        layout={layout}
      />
      {refused ? (
        <p role="status">{refused}</p>
      ) : (
        step && (
          <>
            <StepBar steps={steps}>
              <p>{step.text}</p>
              {(algorithm === 'dijkstra' || algorithm === 'kruskal') && !weighted && steps.index === 0 && <p className="text-soft">Ce graphe n’a pas de poids : chaque arête compte pour 1.</p>}
            </StepBar>
            <div className="space-y-1">
              {waitingLabel[algorithm] && <Fact label={waitingLabel[algorithm]}>{listed(step.waiting)}</Fact>}
              <Fact label={algorithm === 'kruskal' ? 'Sommets reliés' : 'Traités, dans l’ordre'}>{listed(step.done)}</Fact>
              {step.distances && <Fact label="Distances">{nodes.map((n) => `${n} ${step.distances?.[n] ?? '∞'}`).join(', ')}</Fact>}
            </div>
          </>
        )
      )}
    </div>
  )
}
