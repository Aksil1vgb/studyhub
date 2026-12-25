import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/Button'
import { LoadError, Loading } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { NoteEditor } from './NoteEditor'
import { useCreateNote, useNotes } from './notes'

/** Notes d'un cours : la liste, ou la note ouverte. Utilisé dans la page du cours et à côté du lecteur. */
export function NotesPanel({ courseId, initialNoteId = null }: { courseId: string; initialNoteId?: string | null }) {
  const notes = useNotes(courseId)
  const create = useCreateNote(courseId)
  const [openId, setOpenId] = useState(initialNoteId)

  if (notes.isPending) return <Loading />
  if (notes.isError) return <LoadError error={notes.error} retry={() => void notes.refetch()} />
  const open = notes.data.find((note) => note.id === openId)
  if (open) return <NoteEditor key={open.id} note={open} onClose={() => setOpenId(null)} />

  return (
    <>
      {notes.data.length === 0 && <p className="mb-3 max-w-prose text-soft">Tu n’as pas encore pris de note dans ce cours.</p>}
      <ul className="mb-2">
        {notes.data.map((note) => (
          <li key={note.id}>
            <button type="button" onClick={() => setOpenId(note.id)} className="block w-full rounded-md px-2 py-2.5 text-left hover:bg-panel">
              <span className="block truncate font-medium">{note.title || 'Note sans titre'}</span>
              <span className="block text-sm text-soft">Modifiée le {dateTime(note.updatedAt)}</span>
            </button>
          </li>
        ))}
      </ul>
      <Button disabled={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (note) => setOpenId(note.id) })}>
        <Plus size={18} aria-hidden /> Nouvelle note
      </Button>
      {create.isError && (
        <p role="alert" className="mt-3 text-danger">
          {errorMessage(create.error)}
        </p>
      )}
    </>
  )
}
