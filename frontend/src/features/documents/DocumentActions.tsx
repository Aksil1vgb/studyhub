import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { Menu } from '../../components/Menu'
import { api } from '../../lib/api'
import type { CourseDocument } from '../../lib/types'
import { useOrganisationMutation } from '../subjects/subjects'
import { DocumentDialog } from './DocumentDialog'
import { download } from './documents'

/** Menu d'un document, commun à la page du cours et au lecteur. */
export function DocumentActions({ document, onDeleted }: { document: CourseDocument; onDeleted?: () => void }) {
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const close = () => setDialog(null)
  const remove = useOrganisationMutation(() => api('DELETE', `/documents/${document.id}`))
  return (
    <>
      <Menu
        label={`Actions pour ${document.title}`}
        items={[
          { label: 'Modifier', onSelect: () => setDialog('edit') },
          { label: 'Télécharger l’original', onSelect: () => download(document.id) },
          { label: 'Supprimer', danger: true, onSelect: () => setDialog('delete') },
        ]}
      />
      {dialog === 'edit' && <DocumentDialog document={document} onClose={close} />}
      {dialog === 'delete' && (
        <FormDialog
          title={`Supprimer « ${document.title} » ?`}
          submitLabel="Supprimer définitivement"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={close}
          onSubmit={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                close()
                onDeleted?.()
              },
            })
          }
        >
          <p>La copie gardée par StudyHub sera effacée. Le fichier de ton ordinateur ne change pas. Ta synthèse, tes visuels, tes QCM, tes exercices et tes flashcards gardent les extraits qui en viennent.</p>
        </FormDialog>
      )}
    </>
  )
}
