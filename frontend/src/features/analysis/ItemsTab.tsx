import { Plus, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { SelectField, TextArea, TextField } from '../../components/Field'
import { ApiError, errorMessage } from '../../lib/api'
import { count, pageRange } from '../../lib/format'
import type { AnalysisDetails, ExtractedItem, ItemType } from '../../lib/types'
import { itemTypes, reflow, useAnalysisAction, useDeleteItem, useSaveItem } from './analysis'

interface Props {
  documentId: string
  details: AnalysisDetails
  page: number
  paged: boolean
  onShow: (page: number) => void
}

export function ItemsTab({ documentId, details, page, paged, onShow }: Props) {
  const [type, setType] = useState<ItemType | ''>('')
  const [editing, setEditing] = useState<ExtractedItem | 'new' | null>(null)
  const [showRejected, setShowRejected] = useState(false)
  const items = details.items.filter((item) => !type || item.type === type)
  const kept = items.filter((item) => item.status !== 'REJECTED')
  const rejected = items.filter((item) => item.status === 'REJECTED')
  const present = itemTypes.filter(({ value }) => details.items.some((item) => item.type === value))
  const row = (item: ExtractedItem) => (
    <ItemRow key={item.id} documentId={documentId} item={item} paged={paged} onShow={onShow} onEdit={() => setEditing(item)} />
  )

  return (
    <div className="space-y-5">
      <p className="text-soft">
        Définitions, théorèmes, exemples et exercices trouvés dans ce document. Écarte ce qui est faux : tout le reste sera validé avec le document.
      </p>
      <Search documentId={documentId} search={details.search} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {present.length > 1 ? (
          <select
            aria-label="Type de passage"
            value={type}
            onChange={(event) => setType(event.target.value as ItemType | '')}
            className="min-h-10 rounded-md border border-line bg-page px-2 hover:bg-hover"
          >
            <option value="">Tous les types ({details.items.filter((i) => i.status !== 'REJECTED').length})</option>
            {present.map(({ value, label }) => (
              <option key={value} value={value}>
                {label} ({details.items.filter((i) => i.type === value && i.status !== 'REJECTED').length})
              </option>
            ))}
          </select>
        ) : (
          <span />
        )}
        <Button variant="quiet" onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden /> Ajouter un passage
        </Button>
      </div>
      {kept.length === 0 && <p>Aucun passage ici. Tu peux quand même valider le document : son texte suffit pour l’assistant.</p>}
      <ul className="divide-y divide-line">{kept.map(row)}</ul>
      {rejected.length > 0 && (
        <div>
          <Button variant="quiet" aria-expanded={showRejected} onClick={() => setShowRejected(!showRejected)}>
            {showRejected ? 'Masquer' : 'Afficher'} {count(rejected.length, 'passage écarté', 'passages écartés')}
          </Button>
          {showRejected && <ul className="divide-y divide-line">{rejected.map(row)}</ul>}
        </div>
      )}
      {editing && (
        <ItemDialog documentId={documentId} item={editing === 'new' ? null : editing} page={page} paged={paged} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

const origins = { RULE: 'Repéré par son intitulé', AI: 'Proposé par l’IA', USER: 'Ajouté par toi' }

interface RowProps {
  documentId: string
  item: ExtractedItem
  paged: boolean
  onShow: (page: number) => void
  onEdit: () => void
}

function ItemRow({ documentId, item, paged, onShow, onEdit }: RowProps) {
  const [open, setOpen] = useState(false)
  const save = useSaveItem(documentId, item.id)
  const remove = useDeleteItem(documentId)
  const text = reflow(item.content)
  const long = text.length > 280 || text.split('\n').length > 4
  const rejected = item.status === 'REJECTED'
  const setStatus = (status: ExtractedItem['status']) =>
    save.mutate({ type: item.type, title: item.title, content: item.content, page: item.pageStart, status })
  const pages = pageRange(item)
  return (
    <li className="space-y-2 py-4">
      <h2 className="font-semibold wrap-anywhere">{item.title}</h2>
      <p className={`whitespace-pre-wrap wrap-anywhere ${rejected ? 'text-soft' : ''} ${long && !open ? 'line-clamp-4' : ''}`}>{text}</p>
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="text-primary underline underline-offset-4">
          {open ? 'Réduire' : 'Tout lire'}
        </button>
      )}
      <p className="text-sm text-soft">
        {itemTypes.find((t) => t.value === item.type)?.label}. {origins[item.origin]}
        {item.edited ? ', texte modifié par toi' : item.origin !== 'USER' ? ', texte exact du document' : ''}.
      </p>
      <div className="-ml-3 flex flex-wrap">
        {paged && (
          <Button variant="quiet" className="px-3!" onClick={() => onShow(item.pageStart)}>
            Voir {pages}
          </Button>
        )}
        <Button variant="quiet" className="px-3!" onClick={onEdit}>
          Modifier
        </Button>
        {item.origin === 'USER' ? (
          <Button variant="quiet" className="px-3!" disabled={remove.isPending} onClick={() => remove.mutate(item.id)}>
            Supprimer
          </Button>
        ) : (
          <Button variant="quiet" className="px-3!" disabled={save.isPending} onClick={() => setStatus(rejected ? 'VALIDATED' : 'REJECTED')}>
            {rejected ? 'Reprendre' : 'Écarter'}
          </Button>
        )}
      </div>
      {(save.isError || remove.isError) && (
        <p role="alert" className="text-danger">
          {errorMessage(save.error ?? remove.error)}
        </p>
      )}
    </li>
  )
}

function ItemDialog({ documentId, item, page, paged, onClose }: { documentId: string; item: ExtractedItem | null; page: number; paged: boolean; onClose: () => void }) {
  const [type, setType] = useState<ItemType>(item?.type ?? 'DEFINITION')
  const [title, setTitle] = useState(item?.title ?? '')
  const [content, setContent] = useState(item?.content ?? '')
  const [at, setAt] = useState(String(item?.pageStart ?? page))
  const save = useSaveItem(documentId, item?.id)
  const fields = save.error instanceof ApiError ? save.error.fields : {}
  return (
    <FormDialog
      title={item ? 'Modifier le passage' : 'Ajouter un passage'}
      submitLabel="Enregistrer"
      pending={save.isPending}
      error={Object.keys(fields).length ? null : save.error}
      onClose={onClose}
      onSubmit={() =>
        save.mutate({ type, title, content, page: Number.parseInt(at, 10) || 0, status: item ? item.status : 'VALIDATED' }, { onSuccess: onClose })
      }
    >
      <SelectField label="Type" value={type} onChange={(event) => setType(event.target.value as ItemType)}>
        {itemTypes.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <TextField label="Titre" value={title} maxLength={300} error={fields.title} onChange={(event) => setTitle(event.target.value)} />
      <TextArea
        label="Texte"
        rows={8}
        value={content}
        hint="Recopie le texte du document, pour que tes révisions s’appuient sur ton cours."
        error={fields.content}
        onChange={(event) => setContent(event.target.value)}
      />
      {paged && <TextField label="Page" inputMode="numeric" value={at} error={fields.page} onChange={(event) => setAt(event.target.value)} />}
    </FormDialog>
  )
}

/** Recherche par le modèle local, à la demande : elle occupe la carte graphique plusieurs minutes. */
function Search({ documentId, search }: { documentId: string; search: AnalysisDetails['search'] }) {
  const start = useAnalysisAction(documentId, 'search')
  const stop = useAnalysisAction(documentId, 'search/stop')
  if (search?.running) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel p-4">
        <p role="status">
          Le modèle lit le document : {search.done} sur {search.total}. {count(search.found, 'passage ajouté', 'passages ajoutés')}.
        </p>
        <Button disabled={stop.isPending} onClick={() => stop.mutate(undefined)}>
          Arrêter
        </Button>
      </div>
    )
  }
  const problem = search?.error ?? (start.isError ? errorMessage(start.error) : null)
  return (
    <div className="space-y-2">
      <Button disabled={start.isPending} onClick={() => start.mutate(undefined)}>
        <Sparkles size={18} aria-hidden /> Chercher d’autres passages avec l’IA
      </Button>
      {problem ? (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      ) : (
        <p className="text-sm text-soft">
          {search
            ? `Recherche terminée : ${count(search.found, 'passage ajouté', 'passages ajoutés')}.${
                search.skipped ? ` ${count(search.skipped, 'extrait n’a pas pu être lu', 'extraits n’ont pas pu être lus')}.` : ''
              }`
            : 'Utile quand le document ne dit pas « Définition » ou « Exemple ». Compte plusieurs minutes pour un long cours. Rien ne quitte ton ordinateur.'}
        </p>
      )}
    </div>
  )
}
