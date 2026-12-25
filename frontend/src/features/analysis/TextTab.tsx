import { useState } from 'react'
import { Button } from '../../components/Button'
import { TextArea } from '../../components/Field'
import { LoadError, Loading } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import type { PageText } from '../../lib/types'
import { usePageText, useSavePage } from './analysis'

/** Texte lu sur la page affichée. Une correction commencée reste sur sa page, même si on parcourt le document. */
export function TextTab({ documentId, page, paged }: { documentId: string; page: number; paged: boolean }) {
  const [editing, setEditing] = useState<{ page: number; content: string } | null>(null)
  const shown = editing?.page ?? page
  const text = usePageText(documentId, shown)
  const save = useSavePage(documentId, shown)
  if (text.isPending) return <Loading />
  if (text.isError) return <LoadError error={text.error} retry={() => void text.refetch()} />

  return (
    <div className="space-y-4">
      <p className="text-soft">
        C’est ce texte que l’IA lira, pas l’image de la page. Corrige-le s’il manque un mot ou une formule.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{paged ? `Page ${shown}` : 'Texte du document'}</h2>
        {!editing && (
          <Button onClick={() => setEditing({ page: shown, content: text.data.content })}>Corriger le texte</Button>
        )}
      </div>
      <Origin text={text.data} />
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate(editing.content, { onSuccess: () => setEditing(null) })
          }}
        >
          <TextArea
            label={paged ? `Texte de la page ${shown}` : 'Texte'}
            rows={18}
            value={editing.content}
            onChange={(event) => setEditing({ ...editing, content: event.target.value })}
          />
          {save.isError && (
            <p role="alert" className="text-danger">
              {errorMessage(save.error)}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={save.isPending}>
              Enregistrer
            </Button>
            <Button onClick={() => setEditing(null)}>Annuler</Button>
          </div>
        </form>
      ) : text.data.content ? (
        <p className="whitespace-pre-wrap wrap-anywhere">{text.data.content}</p>
      ) : (
        <p className="text-soft">Aucun texte n’a été trouvé sur cette page.</p>
      )}
    </div>
  )
}

function Origin({ text }: { text: PageText }) {
  if (text.edited) return <p className="text-sm text-soft">Corrigé par toi.</p>
  if (text.ocr) {
    return (
      <p className="rounded-lg bg-panel p-3">
        Texte lu sur l’image de la page. Vérifie surtout les formules, les symboles et les tableaux, souvent mal reconnus.
      </p>
    )
  }
  return null
}
