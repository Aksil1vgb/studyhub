import { Link } from 'react-router'
import type { Analysis } from '../../lib/types'
import { isWaiting, progressText } from './analysis'

/** État de l'analyse d'un document dans une liste. */
export function AnalysisBadge({ analysis }: { analysis: Analysis }) {
  if (isWaiting(analysis)) return <span className="px-2 text-sm text-soft">{progressText(analysis)}</span>
  const [label, style] = {
    TO_REVIEW: ['À relire', 'border border-line font-medium text-primary hover:bg-hover'],
    VALIDATED: ['Relu', 'text-soft hover:bg-hover'],
    FAILED: ['Analyse impossible', 'text-danger hover:bg-hover'],
  }[analysis.state as 'TO_REVIEW' | 'VALIDATED' | 'FAILED']
  return (
    <Link to={`/documents/${analysis.documentId}/analyse`} className={`inline-flex min-h-9 items-center rounded-md px-2.5 text-sm whitespace-nowrap ${style}`}>
      {label}
    </Link>
  )
}
