import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { Menu } from '../../components/Menu'
import { api } from '../../lib/api'
import type { Chapter } from '../../lib/types'
import { useOrganisationMutation } from '../subjects/subjects'
import { ChapterDialog } from './ChapterDialog'

export function ChapterActions({ chapter, chapters }: { chapter: Chapter; chapters: Chapter[] }) {
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const close = () => setDialog(null)
  const remove = useOrganisationMutation(() => api('DELETE', `/chapters/${chapter.id}`))
  const reorder = useOrganisationMutation((ids: string[]) =>
    api('PUT', `/subjects/${chapter.subjectId}/chapters/order`, { ids }),
  )
  const index = chapters.findIndex((c) => c.id === chapter.id)

  function shift(step: 1 | -1) {
    const ids = chapters.map((c) => c.id).filter((id) => id !== chapter.id)
    ids.splice(index + step, 0, chapter.id)
    reorder.mutate(ids)
  }

  return (
    <>
      <Menu
        label={`Actions pour le chapitre ${chapter.title}`}
        items={[
          { label: 'Renommer', onSelect: () => setDialog('rename') },
          { label: 'Monter', disabled: index === 0, onSelect: () => shift(-1) },
          { label: 'Descendre', disabled: index === chapters.length - 1, onSelect: () => shift(1) },
          { label: 'Supprimer', danger: true, onSelect: () => setDialog('delete') },
        ]}
      />
      {dialog === 'rename' && <ChapterDialog subjectId={chapter.subjectId} chapter={chapter} onClose={close} />}
      {dialog === 'delete' && (
        <FormDialog
          title={`Supprimer le chapitre « ${chapter.title} » ?`}
          submitLabel="Supprimer le chapitre"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={close}
          onSubmit={() => remove.mutate(undefined, { onSuccess: close })}
        >
          <p>Ses cours sont conservés et passent dans « Sans chapitre ».</p>
        </FormDialog>
      )}
    </>
  )
}
