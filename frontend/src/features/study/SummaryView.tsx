import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { SelectField, TextArea } from '../../components/Field'
import { Menu } from '../../components/Menu'
import { LoadError, Loading } from '../../components/Page'
import { ApiError, errorMessage } from '../../lib/api'
import { phone } from '../../lib/phone'
import type { SummaryPoint, SummarySection } from '../../lib/types'
import { reflow } from '../analysis/analysis'
import { SourceDetails } from './SourceDetails'
import { summarySections, useArrangePoints, useDeletePoint, useSavePoint, useSummary, type Summary } from './study'
import { WriteButton, WritingDialog, WritingProgress } from './Writing'

export function SummaryView({ courseId }: { courseId: string }) {
  const summary = useSummary(courseId)
  if (summary.isPending) return <Loading />
  if (summary.isError) return <LoadError error={summary.error} retry={() => void summary.refetch()} />
  return <Content courseId={courseId} summary={summary.data} />
}

function Content({ courseId, summary: { points, writing } }: { courseId: string; summary: Summary }) {
  const [dialog, setDialog] = useState<'write' | 'add' | SummaryPoint | null>(null)
  const arrange = useArrangePoints(courseId)
  const remove = useDeletePoint()
  const close = () => setDialog(null)
  const sections = summarySections
    .map((section) => ({ ...section, points: points.filter((p) => p.section === section.value) }))
    .filter((section) => section.points.length > 0)
  const failure = arrange.error ?? remove.error

  return (
    <div>
      <div className="mb-6 flex flex-wrap gap-2">
        <WriteButton
          label={points.length ? 'Rédiger à nouveau' : 'Rédiger la synthèse'}
          primary={points.length === 0}
          disabled={writing?.running ?? false}
          onClick={() => setDialog('write')}
        />
        {!phone && (
          <Button onClick={() => setDialog('add')}>
            <Plus size={18} aria-hidden /> Ajouter un point
          </Button>
        )}
      </div>
      <WritingProgress courseId={courseId} material="summary" job={writing} />
      {failure && (
        <p role="alert" className="mb-6 text-danger">
          {errorMessage(failure)}
        </p>
      )}
      {points.length === 0 && !writing?.running && (
        <p className="max-w-prose text-soft">
          Ce cours n’a pas encore de synthèse. {phone ? 'Prépare-la sur l’ordinateur, puis mets tes cours à jour.' : 'StudyHub peut la rédiger d’après tes documents validés, et tu peux aussi écrire tes propres points.'}
        </p>
      )}
      <div className="max-w-3xl space-y-10">
        {sections.map(({ value, label, points: list }) => (
          <section key={value} aria-labelledby={`rubrique-${value}`}>
            <h2 id={`rubrique-${value}`} className="mb-1 text-xl font-semibold">
              {label}
            </h2>
            <ul className="divide-y divide-line">
              {list.map((point, index) => {
                const move = (to: number) => {
                  const ids = list.map((p) => p.id).filter((id) => id !== point.id)
                  ids.splice(to, 0, point.id)
                  arrange.mutate({ section: value, ids })
                }
                return (
                  <li key={point.id} className="flex items-start gap-3 py-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="whitespace-pre-wrap wrap-anywhere">{reflow(point.content)}</p>
                      <SourceDetails {...point} />
                    </div>
                    <Menu
                      label={`Actions pour le point ${index + 1}, ${label}`}
                      items={[
                        { label: 'Modifier', onSelect: () => setDialog(point) },
                        { label: 'Monter', disabled: index === 0 || arrange.isPending, onSelect: () => move(index - 1) },
                        { label: 'Descendre', disabled: index === list.length - 1 || arrange.isPending, onSelect: () => move(index + 1) },
                        { label: 'Supprimer', danger: true, disabled: remove.isPending, onSelect: () => remove.mutate(point.id) },
                      ]}
                    />
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      {dialog === 'write' && <WritingDialog courseId={courseId} material="summary" again={points.length > 0} onClose={close} />}
      {dialog !== null && dialog !== 'write' && <PointDialog courseId={courseId} point={dialog === 'add' ? null : dialog} onClose={close} />}
    </div>
  )
}

function PointDialog({ courseId, point, onClose }: { courseId: string; point: SummaryPoint | null; onClose: () => void }) {
  const [section, setSection] = useState<SummarySection>(point?.section ?? 'NOTION')
  const [content, setContent] = useState(point?.content ?? '')
  const save = useSavePoint(courseId, point?.id)
  const fields = save.error instanceof ApiError ? save.error.fields : {}
  return (
    <FormDialog
      title={point ? 'Modifier le point' : 'Ajouter un point'}
      submitLabel="Enregistrer"
      pending={save.isPending}
      error={Object.keys(fields).length ? null : save.error}
      onClose={onClose}
      onSubmit={() => save.mutate({ section, content }, { onSuccess: onClose })}
    >
      <SelectField label="Rubrique" value={section} onChange={(event) => setSection(event.target.value as SummarySection)}>
        {summarySections.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <TextArea label="Contenu" rows={7} value={content} error={fields.content} onChange={(event) => setContent(event.target.value)} />
    </FormDialog>
  )
}
