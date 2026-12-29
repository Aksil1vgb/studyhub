import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import { LoadError, Loading } from '../../components/Page'
import type { Visual } from '../../lib/types'
import { WriteButton, WritingDialog, WritingProgress } from '../study/Writing'
import { VisualDialog } from './VisualDialog'
import { kindLabel, useVisuals, type VisualList } from './visuals'
import { phone } from '../../lib/phone'

export function VisualsView({ courseId }: { courseId: string }) {
  const visuals = useVisuals(courseId)
  if (visuals.isPending) return <Loading />
  if (visuals.isError) return <LoadError error={visuals.error} retry={() => void visuals.refetch()} />
  return <Content courseId={courseId} {...visuals.data} />
}

function Content({ courseId, visuals, writing }: { courseId: string } & VisualList) {
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'write' | 'add' | null>(null)
  const [showDiscarded, setShowDiscarded] = useState(false)
  const close = () => setDialog(null)
  const kept = visuals.filter((v) => !v.discarded)
  const discarded = visuals.filter((v) => v.discarded)

  return (
    <div className="max-w-3xl">
      <div className="mb-6 flex flex-wrap gap-2">
        <WriteButton label="Chercher ce qui se visualise" primary={!kept.length} disabled={writing?.running ?? false} onClick={() => setDialog('write')} />
        {!phone && (
          <Button onClick={() => setDialog('add')}>
            <Plus size={18} aria-hidden /> Nouveau visuel
          </Button>
        )}
      </div>
      <WritingProgress courseId={courseId} material="visuals" job={writing} />
      {kept.length > 0 ? (
        <Lines visuals={kept} />
      ) : (
        !writing?.running && (
          <p className="max-w-prose text-soft">
            Rien à visualiser pour l’instant.{' '}
            {phone
              ? 'Prépare des visuels sur l’ordinateur, puis mets tes cours à jour.'
              : 'Ajoute un automate, une expression régulière, un graphe, des processus à ordonnancer, une courbe, une figure, un schéma ou le lien d’une vidéo, ou laisse l’IA locale chercher dans ton cours ce qui se comprend mieux en image.'}
          </p>
        )
      )}
      {discarded.length > 0 && (
        <section aria-label="Visuels écartés" className="mt-10">
          <Button variant="quiet" className="-ml-3.5" aria-expanded={showDiscarded} onClick={() => setShowDiscarded(!showDiscarded)}>
            {showDiscarded ? 'Masquer' : 'Voir'} les visuels écartés ({discarded.length})
          </Button>
          {showDiscarded && <Lines visuals={discarded} />}
        </section>
      )}
      {dialog === 'write' && <WritingDialog courseId={courseId} material="visuals" again={visuals.length > 0} onClose={close} />}
      {dialog === 'add' && <VisualDialog courseId={courseId} onClose={close} onSaved={(id) => void navigate(`/visuels/${id}`)} />}
    </div>
  )
}

function Lines({ visuals }: { visuals: Visual[] }) {
  return (
    <ul className="divide-y divide-line">
      {visuals.map(({ id, title, config, origin }) => (
        <li key={id}>
          <Link to={`/visuels/${id}`} className="group block rounded-md py-3">
            <span className="block font-medium wrap-anywhere underline-offset-4 group-hover:underline">{title}</span>
            <span className="block text-sm text-soft">
              {kindLabel(config.kind)}, {origin === 'AI' ? 'proposé par l’IA' : 'ajouté par toi'}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
