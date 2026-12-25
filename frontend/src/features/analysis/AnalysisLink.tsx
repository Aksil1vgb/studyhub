import { ScanText } from 'lucide-react'
import { Link } from 'react-router'
import { isWaiting, progressText, useAnalyses } from './analysis'

/** Accès à la relecture depuis le lecteur. */
export function AnalysisLink({ documentId }: { documentId: string }) {
  const analysis = useAnalyses().data?.find((a) => a.documentId === documentId)
  if (!analysis) return null
  const label = isWaiting(analysis) ? 'Analyse en cours' : analysis.state === 'TO_REVIEW' ? 'Relire l’analyse' : 'Analyse'
  return (
    <Link
      to={`/documents/${documentId}/analyse`}
      title={isWaiting(analysis) ? progressText(analysis) : undefined}
      className={`inline-flex min-h-10 items-center gap-2 rounded-md px-3 font-medium whitespace-nowrap max-sm:px-2 ${
        analysis.state === 'TO_REVIEW' ? 'bg-primary text-on-primary hover:opacity-90' : 'border border-line hover:bg-hover'
      }`}
    >
      <ScanText size={18} aria-hidden />
      <span className="max-sm:sr-only">{label}</span>
    </Link>
  )
}
