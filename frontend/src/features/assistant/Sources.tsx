import { useState, type RefObject } from 'react'
import { Link } from 'react-router'
import { count, pageRange } from '../../lib/format'
import type { MessageSource } from '../../lib/types'
import { reflow } from '../analysis/analysis'
import { closest } from './search'

interface Props {
  sources: MessageSource[]
  answer: string
  listRef: RefObject<HTMLDivElement | null>
}

/** Passages fournis au modèle : ceux que la réponse cite, puis les autres, repliés. */
export function Sources({ sources, answer, listRef }: Props) {
  const cited = sources.filter((s) => s.cited)
  const others = sources.filter((s) => !s.cited)
  if (sources.length === 0) return null
  return (
    <div ref={listRef} className="mt-5 space-y-3">
      {cited.length > 0 && (
        <section>
          <h3 className="mb-1 font-semibold">{cited.length > 1 ? 'Passages cités' : 'Passage cité'}</h3>
          <SourceList sources={cited} answer={answer} />
        </section>
      )}
      {others.length > 0 && (
        <details>
          <summary className="w-fit cursor-pointer rounded-md py-1 text-sm text-soft hover:underline">
            {cited.length > 0
              ? `${count(others.length, 'autre passage consulté', 'autres passages consultés')}, sans être ${others.length > 1 ? 'cités' : 'cité'}`
              : `${count(others.length, 'passage consulté', 'passages consultés')}`}
          </summary>
          <SourceList sources={others} answer={answer} />
        </details>
      )}
    </div>
  )
}

function SourceList({ sources, answer }: { sources: MessageSource[]; answer: string }) {
  return (
    <ul className="divide-y divide-line">
      {sources.map((source) => (
        <Source key={source.number} source={source} answer={answer} />
      ))}
    </ul>
  )
}

const LONG = 220

function Source({ source, answer }: { source: MessageSource; answer: string }) {
  const [open, setOpen] = useState(false)
  const text = reflow(source.excerpt)
  const long = text.length > LONG || text.split('\n').length > 3
  const pages = pageRange(source)
  return (
    <li data-passage={source.number} tabIndex={-1} className="scroll-mt-4 scroll-mb-48 py-3">
      <p className="wrap-anywhere">
        <span className="mr-2 inline-block min-w-6 rounded bg-panel px-1.5 text-center text-sm font-semibold">{source.number}</span>
        {source.documentId ? (
          <Link
            to={`/documents/${source.documentId}?page=${source.pageStart}`}
            className="font-medium text-primary underline underline-offset-4"
          >
            {source.title}, {pages}
          </Link>
        ) : (
          <span className="font-medium">
            {source.title}, {pages} <span className="font-normal text-soft">(document supprimé depuis)</span>
          </span>
        )}
      </p>
      {source.section && <p className="mt-1 text-sm text-soft wrap-anywhere">{source.section}</p>}
      <blockquote className={`mt-1.5 text-sm whitespace-pre-wrap wrap-anywhere ${long && !open ? 'line-clamp-3' : ''}`}>
        {long && !open ? closest(text, answer).replace(/\n+/g, ' ') : text}
      </blockquote>
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 text-sm text-primary underline underline-offset-4">
          {open ? 'Réduire' : 'Tout lire'}
        </button>
      )}
    </li>
  )
}
