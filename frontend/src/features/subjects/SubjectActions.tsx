import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { Menu } from '../../components/Menu'
import { api } from '../../lib/api'
import { count } from '../../lib/format'
import type { Subject } from '../../lib/types'
import { SubjectDialog } from './SubjectDialog'
import { useOrganisationMutation } from './subjects'

/** Menu d'une matière, commun à la liste et à la page de la matière. */
export function SubjectActions({ subject, onRemoved }: { subject: Subject; onRemoved?: () => void }) {
  const [dialog, setDialog] = useState<'edit' | 'delete' | 'archive' | null>(null)
  const close = () => setDialog(null)
  const restore = useOrganisationMutation(() => api('POST', `/subjects/${subject.id}/restore`))
  const archive = useOrganisationMutation(() => api('POST', `/subjects/${subject.id}/archive`))
  const remove = useOrganisationMutation(() => api('DELETE', `/subjects/${subject.id}`))
  const done = () => {
    close()
    onRemoved?.()
  }

  return (
    <>
      <Menu
        label={`Actions pour ${subject.name}`}
        items={[
          { label: 'Modifier', onSelect: () => setDialog('edit') },
          subject.archived
            ? { label: 'Restaurer', onSelect: () => restore.mutate(undefined) }
            : { label: 'Archiver', onSelect: () => setDialog('archive') },
          { label: 'Supprimer', danger: true, onSelect: () => setDialog('delete') },
        ]}
      />
      {dialog === 'edit' && <SubjectDialog subject={subject} onClose={close} />}
      {dialog === 'archive' && (
        <FormDialog
          title={`Archiver « ${subject.name} » ?`}
          submitLabel="Archiver"
          pending={archive.isPending}
          error={archive.error}
          onClose={close}
          onSubmit={() => archive.mutate(undefined, { onSuccess: done })}
        >
          <p>La matière et ses cours quittent tes listes. Rien n’est supprimé : tu peux la restaurer depuis les archives.</p>
        </FormDialog>
      )}
      {dialog === 'delete' && (
        <FormDialog
          title={`Supprimer « ${subject.name} » ?`}
          submitLabel="Supprimer définitivement"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={close}
          onSubmit={() => remove.mutate(undefined, { onSuccess: done })}
        >
          <p>
            {subject.courseCount > 0
              ? `La matière, ses chapitres et ${count(subject.courseCount, 'cours', 'cours')} seront supprimés, avec leurs documents, leurs notes, leurs synthèses, leurs visuels, leurs QCM, leurs exercices et leurs flashcards. Cette action est irréversible.`
              : 'La matière et ses chapitres seront supprimés. Cette action est irréversible.'}
          </p>
        </FormDialog>
      )}
    </>
  )
}
