import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { TextField } from '../../components/Field'
import { api, ApiError } from '../../lib/api'
import type { Chapter } from '../../lib/types'
import { useOrganisationMutation } from '../subjects/subjects'

export function ChapterDialog({ subjectId, chapter, onClose }: { subjectId: string; chapter?: Chapter; onClose: () => void }) {
  const [title, setTitle] = useState(chapter?.title ?? '')
  const save = useOrganisationMutation((value: string) =>
    chapter
      ? api<Chapter>('PUT', `/chapters/${chapter.id}`, { title: value })
      : api<Chapter>('POST', `/subjects/${subjectId}/chapters`, { title: value }),
  )
  return (
    <FormDialog
      title={chapter ? 'Renommer le chapitre' : 'Nouveau chapitre'}
      submitLabel={chapter ? 'Enregistrer' : 'Créer le chapitre'}
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() => save.mutate(title, { onSuccess: onClose })}
    >
      <TextField
        label="Titre"
        maxLength={200}
        value={title}
        error={save.error instanceof ApiError ? save.error.fields.title : undefined}
        onChange={(e) => setTitle(e.target.value)}
      />
    </FormDialog>
  )
}
