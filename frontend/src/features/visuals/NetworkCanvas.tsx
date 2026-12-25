import { BaseEdge, Controls, EdgeLabelRenderer, Handle, Position, ReactFlow, type Edge, type EdgeProps, type Node, type NodeProps, type OnNodesChange } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './network.css'
import { useId, useMemo, useState } from 'react'
import { arrows, type Arrow, type Boxes, type Point } from './layout'

/** `current` : étape montrée. `done` : déjà traité ou retenu. */
export type Tone = 'current' | 'done'

// React Flow demande des données de type « dictionnaire », ce qu'une interface n'est pas.
export type NetworkNode = {
  name: string
  tone?: Tone
  /** Texte sous le nœud, par exemple une distance. */
  note?: string
  initial?: boolean
  accepting?: boolean
}
export interface NetworkLink {
  from: string
  to: string
  label: string
  tone?: Tone
}

interface Props {
  /** Phrase lue à la place du dessin par un lecteur d'écran. */
  description: string
  nodes: NetworkNode[]
  links: NetworkLink[]
  directed: boolean
  round: boolean
  layout: Boxes
}

type CanvasNode = Node<NetworkNode & { round: boolean }>
type CanvasEdge = Edge<{ arrow: Arrow; label: string; tone?: Tone; marker?: string }>

const nodeTypes = { network: NetworkNodeView }
const edgeTypes = { network: NetworkEdgeView }

/** Dessin d'un réseau de nœuds, à déplacer à la souris ou au doigt. À recréer (par `key`) quand la disposition change. */
export default function NetworkCanvas({ description, nodes, links, directed, round, layout }: Props) {
  const markers = useId()
  const [moved, setMoved] = useState<Record<string, Point>>({})
  const boxes = useMemo(
    () => Object.fromEntries(Object.entries(layout).map(([name, box]) => [name, { ...box, ...moved[name] }])),
    [layout, moved],
  )
  const drawn = useMemo(() => arrows(boxes, links, round), [boxes, links, round])

  const canvasNodes = nodes.flatMap((node): CanvasNode[] => {
    const box = boxes[node.name]
    if (!box) return []
    const { width, height } = box
    return [{ id: node.name, type: 'network', position: { x: box.x - width / 2, y: box.y - height / 2 }, width, height, data: { ...node, round } }]
  })
  const canvasEdges = links.flatMap(({ from, to, label, tone }, i): CanvasEdge[] => {
    const arrow = drawn[i]
    if (!arrow) return []
    const marker = directed ? `url(#${markers}-${tone ?? 'idle'})` : undefined
    return [{ id: String(i), source: from, target: to, type: 'network', data: { arrow, label, tone, marker } }]
  })
  // Les flèches suivies sont dessinées en dernier, par-dessus les autres, mais sous les étiquettes.
  canvasEdges.sort((a, b) => Number(!!a.data?.tone) - Number(!!b.data?.tone))

  const onNodesChange: OnNodesChange<CanvasNode> = (changes) => {
    const positions = changes.getByType('position').flatMap(({ id, position }) => {
      const box = boxes[id]
      return box && position ? [[id, { x: position.x + box.width / 2, y: position.y + box.height / 2 }] as const] : []
    })
    if (positions.length) setMoved((previous) => ({ ...previous, ...Object.fromEntries(positions) }))
  }

  return (
    <figure aria-label={description} className="relative h-[clamp(20rem,52vh,30rem)] overflow-hidden rounded-lg border border-line">
      <svg aria-hidden className="absolute size-0">
        <defs>
          {(['idle', 'done', 'current'] as const).map((tone) => (
            <marker key={tone} id={`${markers}-${tone}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="16" markerHeight="16" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={tone === 'idle' ? 'var(--field)' : 'var(--primary)'} />
            </marker>
          ))}
        </defs>
      </svg>
      <ReactFlow
        nodes={canvasNodes}
        edges={canvasEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        fitView
        fitViewOptions={{ padding: { top: 54, bottom: 34, left: 44, right: 34 }, maxZoom: 1.15 }}
        minZoom={0.2}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        preventScrolling={false}
        zoomOnDoubleClick={false}
        deleteKeyCode={null}
        ariaLabelConfig={{
          'controls.ariaLabel': 'Taille du dessin',
          'controls.zoomIn.ariaLabel': 'Agrandir',
          'controls.zoomOut.ariaLabel': 'Réduire',
          'controls.fitView.ariaLabel': 'Tout montrer',
        }}
      >
        <Controls showInteractive={false} position="bottom-left" orientation="horizontal" />
      </ReactFlow>
    </figure>
  )
}

const tones = {
  idle: 'border-field bg-page text-ink',
  done: 'border-primary bg-hover text-ink',
  current: 'border-primary bg-primary text-on-primary font-semibold',
}

function NetworkNodeView({ data }: NodeProps<CanvasNode>) {
  const { name, tone, note, initial, accepting, round } = data
  return (
    <div
      className={`relative flex size-full items-center justify-center border-2 text-center leading-tight ${round ? 'rounded-full px-2' : 'rounded-md px-3 text-sm'} ${tones[tone ?? 'idle']}`}
    >
      {/* Un cercle double marque un état final, une flèche sans origine l'état initial : ce sont les conventions du cours. */}
      {accepting && <span aria-hidden className="absolute inset-[3px] rounded-full border-2 border-current" />}
      {initial && (
        <svg aria-hidden viewBox="0 0 34 16" className="absolute top-1/2 right-full h-4 w-8.5 -translate-y-1/2 fill-none stroke-ink stroke-2">
          <path d="M 0 8 H 30 M 23 2 L 31 8 L 23 14" />
        </svg>
      )}
      <span className="wrap-anywhere">{name}</span>
      {note !== undefined && <span className="absolute top-full mt-0.5 rounded bg-page px-1 text-sm whitespace-nowrap text-ink">{note}</span>}
      <Handle type="source" position={Position.Right} isConnectable={false} className="invisible" />
      <Handle type="target" position={Position.Left} isConnectable={false} className="invisible" />
    </div>
  )
}

function NetworkEdgeView({ data }: EdgeProps<CanvasEdge>) {
  if (!data) return null
  const { arrow, label, tone, marker } = data
  return (
    <>
      <BaseEdge path={arrow.path} markerEnd={marker} style={{ stroke: tone ? 'var(--primary)' : 'var(--field)', strokeWidth: tone === 'current' ? 4 : tone ? 3 : 1.5 }} />
      {label && (
        <EdgeLabelRenderer>
          <span
            style={{ transform: `translate(-50%, -50%) translate(${arrow.label.x}px, ${arrow.label.y}px)` }}
            className={`absolute max-w-44 rounded bg-page px-1 text-center text-sm leading-tight ${tone ? 'font-semibold text-primary' : 'text-ink'}`}
          >
            {label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
