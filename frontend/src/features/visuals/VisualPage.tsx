import { ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { FormDialog } from '../../components/Dialog'
import { Menu } from '../../components/Menu'
import { LoadError, Loading, Page } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import type { Visual, VisualConfig } from '../../lib/types'
import { useStudyTime } from '../activity/activity'
import { useCourse } from '../courses/courses'
import { SourceDetails } from '../study/SourceDetails'
import { AutomatonView } from './views/AutomatonView'
import { DiagramView } from './views/DiagramView'
import { FunctionView } from './views/FunctionView'
import { GeometryView } from './views/GeometryView'
import { GrammarView } from './views/GrammarView'
import { GraphView } from './views/GraphView'
import { PagingView } from './views/PagingView'
import { RegexView } from './views/RegexView'
import { SchedulingView } from './views/SchedulingView'
import { SegmentationView } from './views/SegmentationView'
import { VisualDialog } from './VisualDialog'
import { useDeleteVisual, useDiscardVisual, useVisual } from './visuals'

export default function VisualPage() {
  const { visualId = '' } = useParams()
  const visual = useVisual(visualId)
  if (visual.isPending) return <Loading />
  if (visual.isError) return <LoadError error={visual.error} retry={() => void visual.refetch()} />
  return <Details key={visualId} visual={visual.data} />
}

function Details({ visual }: { visual: Visual }) {
  const { id, courseId, title, note, config, origin, discarded } = visual
  const course = useCourse(courseId)
  const navigate = useNavigate()
  useStudyTime(courseId)
  const discard = useDiscardVisual()
  const remove = useDeleteVisual()
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const listUrl = `/cours/${courseId}/visuels`

  return (
    <Page
      title={title}
      above={
        <p className="mb-3 text-soft">
          <Link to={listUrl} className="underline-offset-4 hover:underline">
            {course.data ? `${course.data.title}, compréhension visuelle` : 'Retour aux visuels'}
          </Link>
        </p>
      }
      actions={
        <Menu
          label="Actions pour le visuel"
          items={[
            { label: 'Modifier', onSelect: () => setDialog('edit') },
            { label: discarded ? 'Reprendre' : 'Écarter', onSelect: () => discard.mutate({ id, discarded: !discarded }) },
            { label: 'Supprimer', danger: true, onSelect: () => setDialog('delete') },
          ]}
        />
      }
    >
      <div className="space-y-8">
        {discarded && <p className="rounded-lg bg-panel p-4">Ce visuel est écarté : il n’apparaît plus dans la liste.</p>}
        {discard.isError && (
          <p role="alert" className="text-danger">
            {errorMessage(discard.error)}
          </p>
        )}
        {note && <p className="max-w-prose whitespace-pre-line">{note}</p>}
        <Drawing key={JSON.stringify(config)} config={config} />
        <div className="space-y-1">
          <SourceDetails {...visual} />
          {origin === 'AI' && (
            <p className="max-w-prose text-sm text-soft">
              L’IA a choisi les données de départ : compare-les à ton cours, et corrige-les si besoin.{config.kind !== 'DIAGRAM' && ' Les calculs sont faits par StudyHub, sans IA.'}
            </p>
          )}
        </div>
      </div>
      {dialog === 'edit' && <VisualDialog courseId={courseId} visual={visual} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && (
        <FormDialog
          title="Supprimer ce visuel ?"
          submitLabel="Supprimer définitivement"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setDialog(null)}
          onSubmit={() => remove.mutate(id, { onSuccess: () => void navigate(listUrl) })}
        >
          <p>Cette action est irréversible.</p>
        </FormDialog>
      )}
    </Page>
  )
}

function Drawing({ config }: { config: VisualConfig }) {
  switch (config.kind) {
    case 'AUTOMATON':
      return <AutomatonView config={config} />
    case 'GRAPH':
      return <GraphView config={config} />
    case 'SCHEDULING':
      return <SchedulingView config={config} />
    case 'PAGING':
      return <PagingView config={config} />
    case 'FUNCTION':
      return <FunctionView config={config} />
    case 'GRAMMAR':
      return <GrammarView config={config} />
    case 'REGEX':
      return <RegexView config={config} />
    case 'SEGMENTATION':
      return <SegmentationView config={config} />
    case 'GEOMETRY':
      return <GeometryView config={config} />
    case 'DIAGRAM':
      return <DiagramView config={config} />
    case 'VIDEO':
      return (
        <p>
          <a href={config.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-primary underline underline-offset-4">
            <ExternalLink size={18} aria-hidden /> Ouvrir la vidéo sur {new URL(config.url).hostname}
          </a>
        </p>
      )
  }
}
