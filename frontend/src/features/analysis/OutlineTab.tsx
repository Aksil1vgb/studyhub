import { ArrowLeft, ArrowRight, Plus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '../../components/Button'
import { errorMessage } from '../../lib/api'
import type { DocumentSection } from '../../lib/types'
import { useSaveOutline } from './analysis'

const MAX_LEVEL = 4

interface Props {
  documentId: string
  sections: DocumentSection[]
  pageCount: number
  page: number
  paged: boolean
  onShow: (page: number) => void
}

export function OutlineTab({ sections, onShow, paged, ...props }: Props) {
  const [editing, setEditing] = useState(false)
  if (editing) return <OutlineEditor sections={sections} {...props} onClose={() => setEditing(false)} />
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-sm text-soft">
          {sections.length ? 'Ces titres serviront à situer chaque passage dans ton cours.' : 'Aucun titre n’a été reconnu dans ce document.'}
        </p>
        <Button onClick={() => setEditing(true)}>{sections.length ? 'Modifier le plan' : 'Écrire le plan'}</Button>
      </div>
      <ol>
        {sections.map((section, index) => (
          <li key={index} style={{ paddingLeft: `${(section.level - 1) * 1.25}rem` }}>
            <button
              type="button"
              onClick={() => onShow(section.page)}
              className="flex min-h-10 w-full items-baseline gap-3 rounded-md px-2 py-1.5 text-left hover:bg-panel"
            >
              <span className={`min-w-0 flex-1 wrap-anywhere ${section.level === 1 ? 'font-semibold' : ''}`}>{section.title}</span>
              {paged && <span className="shrink-0 text-sm text-soft tabular-nums">page {section.page}</span>}
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}

interface EditorProps {
  documentId: string
  sections: DocumentSection[]
  pageCount: number
  page: number
  onClose: () => void
}

type Row = Omit<DocumentSection, 'page'> & { key: number; page: string }

function OutlineEditor({ documentId, sections, pageCount, page, onClose }: EditorProps) {
  const [rows, setRows] = useState<Row[]>(() => sections.map((section, key) => ({ ...section, page: String(section.page), key })))
  const [nextKey, setNextKey] = useState(sections.length)
  const save = useSaveOutline(documentId)
  const change = (key: number, patch: Partial<Row>) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  const validPage = (row: Row) => /^\d+$/.test(row.page) && Number(row.page) >= 1 && Number(row.page) <= pageCount
  const complete = rows.every((row) => row.title.trim() && validPage(row))

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        // Rangé par page : l'ordre du plan est celui du document.
        const sorted = rows.map(({ level, title, page: at }) => ({ level, title, page: Number(at) })).sort((a, b) => a.page - b.page)
        save.mutate(sorted, { onSuccess: onClose })
      }}
    >
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li key={row.key} className="flex items-center gap-1" style={{ paddingLeft: `${(row.level - 1) * 1}rem` }}>
            <input
              aria-label={`Titre ${index + 1}`}
              value={row.title}
              maxLength={300}
              onChange={(event) => change(row.key, { title: event.target.value })}
              className="min-h-10 min-w-0 flex-1 rounded-md border border-field bg-page px-2"
            />
            <input
              aria-label={`Page du titre ${index + 1}`}
              inputMode="numeric"
              value={row.page}
              aria-invalid={!validPage(row)}
              onChange={(event) => change(row.key, { page: event.target.value })}
              className="min-h-10 w-14 rounded-md border border-field bg-page px-2 text-center tabular-nums aria-invalid:border-danger"
            />
            <IconButton label={`Monter d’un niveau le titre ${index + 1}`} disabled={row.level === 1} onClick={() => change(row.key, { level: row.level - 1 })}>
              <ArrowLeft size={17} aria-hidden />
            </IconButton>
            <IconButton label={`Descendre d’un niveau le titre ${index + 1}`} disabled={row.level === MAX_LEVEL} onClick={() => change(row.key, { level: row.level + 1 })}>
              <ArrowRight size={17} aria-hidden />
            </IconButton>
            <IconButton label={`Retirer le titre ${index + 1}`} onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))}>
              <Trash2 size={17} aria-hidden />
            </IconButton>
          </li>
        ))}
      </ul>
      <Button
        variant="quiet"
        onClick={() => {
          setRows([...rows, { key: nextKey, level: 1, title: '', page: String(page) }])
          setNextKey(nextKey + 1)
        }}
      >
        <Plus size={18} aria-hidden /> Ajouter un titre à la page {page}
      </Button>
      {!complete && <p className="text-sm text-soft">Chaque titre a besoin d’un texte et d’une page entre 1 et {pageCount}.</p>}
      {save.isError && (
        <p role="alert" className="text-danger">
          {errorMessage(save.error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!complete || save.isPending}>
          Enregistrer le plan
        </Button>
        <Button onClick={onClose}>Annuler</Button>
      </div>
    </form>
  )
}

function IconButton({ label, children, ...props }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="grid size-9 shrink-0 place-items-center rounded-md text-soft hover:bg-hover hover:text-ink disabled:opacity-40"
      {...props}
    >
      {children}
    </button>
  )
}
