import { lazy, Suspense } from 'react'
import { Markdown } from '../../components/Markdown'
import { LoadError, Loading } from '../../components/Page'
import type { CourseDocument } from '../../lib/types'
import { isText, pdfUrl, useDocumentText } from './documents'
import { phone } from '../../lib/phone'

const PdfReader = lazy(() => import('./PdfReader'))

interface Props {
  document: CourseDocument
  initialPage: number
  onPage: (page: number) => void
  target?: { page: number } | null
}

/** Affiche un document de n'importe quel format. */
export function DocumentView({ document, ...reading }: Props) {
  if (isText(document)) return <TextReader document={document} />
  return (
    <Suspense fallback={<Loading />}>
      <PdfReader url={pdfUrl(document.id)} {...reading} />
    </Suspense>
  )
}

function TextReader({ document }: { document: CourseDocument }) {
  const text = useDocumentText(document.id)
  if (text.isPending) return <Loading />
  if (text.isError) return <LoadError error={text.error} retry={() => void text.refetch()} />
  return (
    <div tabIndex={0} role="region" aria-label="Contenu du document" className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="mx-auto max-w-prose">
        {phone && (document.format === 'DOCX' || document.format === 'PPTX') && (
          <p className="mb-6 rounded-lg bg-panel p-4 text-soft">Texte seul. Les images et la mise en page se voient sur l’ordinateur.</p>
        )}
        {document.format === 'MARKDOWN' ? <Markdown>{text.data}</Markdown> : <p className="whitespace-pre-wrap wrap-anywhere">{text.data}</p>}
      </div>
    </div>
  )
}
