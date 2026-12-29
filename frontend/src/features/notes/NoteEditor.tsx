import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { TextArea, TextField } from '../../components/Field'
import { Menu } from '../../components/Menu'
import { Markdown } from '../../components/Markdown'
import { errorMessage } from '../../lib/api'
import { Draft, draftStatus, useDraft } from '../../lib/draft'
import type { Note } from '../../lib/types'
import { notesKey, saveNote, useDeleteNote } from './notes'

export function NoteEditor({ note, onClose }: { note: Note; onClose: () => void }) {
  const client = useQueryClient()
  const [draft] = useState(
    () =>
      new Draft(note, ['title', 'content'], async (changed) => {
        const saved = await saveNote(changed)
        client.setQueryData<Note[]>(notesKey(note.courseId), (list) => list?.map((n) => (n.id === saved.id ? saved : n)))
        return saved
      }),
  )
  const { title, content, status, error } = useDraft(draft)
  const [preview, setPreview] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const remove = useDeleteNote(note)

  async function close() {
    if (await draft.flush()) onClose()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="quiet" className="px-2!" onClick={() => void close()}>
          <ArrowLeft size={17} aria-hidden /> Toutes les notes
        </Button>
        <span role="status" className={`mr-auto text-sm ${status === 'failed' ? 'text-danger' : 'text-soft'}`}>
          {draftStatus[status]}
        </span>
        <Button variant="quiet" aria-pressed={preview} onClick={() => setPreview(!preview)}>
          {preview ? 'Modifier' : 'Aperçu'}
        </Button>
        <Menu onPhone label="Actions pour la note" items={[{ label: 'Supprimer', danger: true, onSelect: () => setDeleting(true) }]} />
      </div>
      {status === 'failed' && (
        <div role="alert" className="space-y-2">
          <p className="text-danger">{errorMessage(error)} Ton texte est toujours ici.</p>
          <Button onClick={() => void draft.flush()}>Réessayer</Button>
        </div>
      )}
      {preview ? (
        <>
          <h3 className="text-xl font-semibold">{title || 'Note sans titre'}</h3>
          {content ? <Markdown>{content}</Markdown> : <p className="text-soft">Cette note est vide.</p>}
        </>
      ) : (
        <>
          <TextField label="Titre de la note" maxLength={200} value={title} onChange={(e) => draft.edit({ title: e.target.value })} />
          <TextArea
            label="Texte"
            hint="Mise en forme Markdown : # titre, **gras**, - liste, `code`."
            rows={14}
            maxLength={200_000}
            value={content}
            onChange={(e) => draft.edit({ content: e.target.value })}
          />
        </>
      )}
      {deleting && (
        <FormDialog
          title={`Supprimer « ${title || 'Note sans titre'} » ?`}
          submitLabel="Supprimer définitivement"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setDeleting(false)}
          onSubmit={async () => {
            // Un enregistrement encore en route échouerait après la suppression.
            await draft.flush()
            remove.mutate(undefined)
          }}
        >
          <p>Cette action est irréversible.</p>
        </FormDialog>
      )}
    </div>
  )
}
