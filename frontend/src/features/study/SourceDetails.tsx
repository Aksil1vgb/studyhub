import { Link } from 'react-router'
import { pageRange } from '../../lib/format'
import type { StudyOrigin, StudySource } from '../../lib/types'
import { reflow } from '../analysis/analysis'
import { originText } from './study'

interface SourceDetailsProps {
  origin: StudyOrigin
  edited: boolean
  source: StudySource | null
  /** Question du QCM à retrouver depuis le document. */
  quizUrl?: string
}

/** Origine d'un contenu, avec le passage à vérifier quand il vient d'un document. */
export function SourceDetails({ origin, edited, source, quizUrl }: SourceDetailsProps) {
  const text = originText({ origin, edited })
  if (!source) return <p className="text-sm text-soft">{text}.</p>
  return (
    <details className="text-sm">
      <summary className="w-fit cursor-pointer rounded-md text-soft hover:underline">
        {text} : {source.title}, {pageRange(source)}
      </summary>
      <div className="mt-2 space-y-1.5 border-l-2 border-line pl-4">
        {source.section && <p className="text-soft wrap-anywhere">{source.section}</p>}
        <blockquote className="whitespace-pre-wrap wrap-anywhere">{reflow(source.excerpt)}</blockquote>
        {source.documentId ? (
          <Link
            to={`/documents/${source.documentId}?page=${source.pageStart}`}
            state={quizUrl && { quizUrl }}
            className="inline-block text-primary underline underline-offset-4"
          >
            Ouvrir le document à cette page
          </Link>
        ) : (
          <p className="text-soft">Ce document a été supprimé depuis.</p>
        )}
      </div>
    </details>
  )
}
