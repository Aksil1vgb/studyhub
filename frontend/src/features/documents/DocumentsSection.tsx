import { FileText, Presentation, ScrollText, Upload } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { LoadError, Loading } from '../../components/Page'
import type { Analysis, CourseDocument } from '../../lib/types'
import { useAnalyses } from '../analysis/analysis'
import { AnalysisBadge } from '../analysis/AnalysisBadge'
import { CourseReview } from '../analysis/CourseReview'
import { DocumentActions } from './DocumentActions'
import { acceptedFiles, describeDocument, documentRoles, useDocuments } from './documents'
import { ImportDialog } from './ImportDialog'
import { phone } from '../../lib/phone'

const icons = { PDF: FileText, DOCX: FileText, PPTX: Presentation, TXT: ScrollText, MARKDOWN: ScrollText }

export function DocumentsSection({ courseId }: { courseId: string }) {
  const documents = useDocuments(courseId)
  const analyses = useAnalyses().data?.filter((a) => a.courseId === courseId) ?? []
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[] | null>(null)
  const [over, setOver] = useState(false)

  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  function drop(event: DragEvent) {
    if (!carriesFiles(event)) return
    event.preventDefault()
    setOver(false)
    const dropped = [...event.dataTransfer.files]
    if (dropped.length) setFiles(dropped)
  }

  return (
    <section
      aria-labelledby="documents"
      onDragOver={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={drop}
      className={`-mx-3.5 rounded-lg border-2 border-dashed p-3 ${over ? 'border-primary bg-panel' : 'border-transparent'}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="documents" className="text-xl font-semibold">
          Documents
        </h2>
        {!phone && (
          <Button variant="primary" onClick={() => input.current?.click()}>
            <Upload size={18} aria-hidden /> Importer des documents
          </Button>
        )}
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={acceptedFiles}
          aria-label="Fichiers à importer"
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])]
            // Permet de choisir à nouveau le même fichier.
            event.target.value = ''
            if (chosen.length) setFiles(chosen)
          }}
        />
      </div>

      {documents.isPending && <Loading />}
      {documents.isError && <LoadError error={documents.error} retry={() => void documents.refetch()} />}
      {documents.data?.length === 0 && (
        <p className="max-w-prose text-soft">
          {phone ? 'Aucun document dans ce cours.' : 'Choisis tes fichiers, ou dépose-les ici : PDF, DOCX, PPTX, TXT ou Markdown, 200 Mo au maximum par fichier. Ils restent sur ton ordinateur.'}
        </p>
      )}
      <CourseReview courseId={courseId} analyses={analyses} />
      <div className="space-y-5">
        {documentRoles.map(({ value, group }) => {
          const list = documents.data?.filter((d) => d.role === value) ?? []
          return (
            list.length > 0 && (
              <div key={value}>
                <h3 className="mb-1 font-semibold text-soft">{group}</h3>
                <ul>
                  {list.map((document) => (
                    <DocumentRow key={document.id} document={document} analysis={analyses.find((a) => a.documentId === document.id)} />
                  ))}
                </ul>
              </div>
            )
          )
        })}
      </div>
      {files && <ImportDialog courseId={courseId} files={files} onClose={() => setFiles(null)} />}
    </section>
  )
}

function DocumentRow({ document, analysis }: { document: CourseDocument; analysis: Analysis | undefined }) {
  const Icon = icons[document.format]
  return (
    <li className="flex items-center rounded-md hover:bg-panel">
      <Link to={`/documents/${document.id}`} className="group flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5">
        <Icon size={20} aria-hidden className="shrink-0 text-soft" />
        <span className="min-w-0">
          <span className="block truncate font-medium underline-offset-4 group-hover:underline">{document.title}</span>
          <span className="block text-sm text-soft">{describeDocument(document)}</span>
        </span>
      </Link>
      {analysis && <AnalysisBadge analysis={analysis} />}
      <DocumentActions document={document} />
    </li>
  )
}
