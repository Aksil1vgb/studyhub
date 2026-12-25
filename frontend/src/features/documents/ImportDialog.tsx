import { useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { errorMessage } from '../../lib/api'
import { count, fileSize } from '../../lib/format'
import type { CourseDocument, DocumentRole } from '../../lib/types'
import { isWaiting, progressText, summary, useAnalysis } from '../analysis/analysis'
import { useCourse } from '../courses/courses'
import { organisationKey, useSubjects } from '../subjects/subjects'
import { describeDocument, documentRoles, guessRole, uploadDocument } from './documents'

interface Item {
  file: File
  role: DocumentRole
  sending?: boolean
  error?: string
  imported?: CourseDocument
}

export function ImportDialog({ courseId, files, onClose }: { courseId: string; files: File[]; onClose: () => void }) {
  const client = useQueryClient()
  const [items, setItems] = useState<Item[]>(() => files.map((file) => ({ file, role: guessRole(file.name) })))
  const [running, setRunning] = useState(false)
  const course = useCourse(courseId).data
  const subject = useSubjects().data?.find((s) => s.id === course?.subjectId)
  const remaining = items.filter((item) => !item.imported)
  const failed = items.filter((item) => item.error).length

  const change = (index: number, patch: Partial<Item>) =>
    setItems((list) => list.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  // Un fichier à la fois : un échec n'empêche pas les suivants, et le serveur n'est pas saturé.
  async function run() {
    setRunning(true)
    for (const [index, item] of items.entries()) {
      if (item.imported) continue
      change(index, { sending: true, error: undefined })
      try {
        change(index, { sending: false, imported: await uploadDocument(courseId, item.file, item.role) })
      } catch (error) {
        change(index, { sending: false, error: errorMessage(error) })
      }
    }
    setRunning(false)
    await client.invalidateQueries({ queryKey: organisationKey })
  }

  const done = items.length - remaining.length
  return (
    <Dialog title={remaining.length ? `Importer ${count(items.length, 'document')}` : 'Import terminé'} onClose={() => !running && onClose()}>
      {course && (
        <p className="mb-4 text-soft">
          {subject && `${subject.name}, `}
          {course.title}
        </p>
      )}
      <ul className="-mr-2 max-h-[55dvh] space-y-3 overflow-y-auto pr-2">
        {items.map(({ file, role, sending, error, imported }, index) => (
          <li key={index} className="border-b border-line pb-3 last:border-0">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium wrap-anywhere">{file.name}</p>
                <p className="flex items-center gap-1.5 text-sm text-soft">
                  {imported && <Check size={16} aria-hidden className="shrink-0" />}
                  {imported ? `Importé : ${describeDocument(imported)}` : sending ? 'Import en cours…' : fileSize(file.size)}
                </p>
              </div>
              {!imported && (
                <select
                  aria-label={`Type de ${file.name}`}
                  value={role}
                  disabled={running}
                  onChange={(e) => change(index, { role: e.target.value as DocumentRole })}
                  className="min-h-10 shrink-0 rounded-md border border-field bg-page px-2"
                >
                  {documentRoles.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {imported && <Recap document={imported} />}
            {error && (
              <p className="mt-1.5 flex gap-2 text-sm text-danger">
                <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
                {error}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p role="status" className="mt-4 text-soft">
        {running && `${done} sur ${items.length} importés`}
        {!running && failed > 0 && `${count(failed, 'fichier refusé', 'fichiers refusés')}.${done > 0 ? ' Les autres sont importés.' : ''}`}
      </p>
      <div className="mt-5 flex justify-end gap-2">
        {remaining.length > 0 ? (
          <>
            <Button onClick={onClose} disabled={running}>
              {failed ? 'Fermer' : 'Annuler'}
            </Button>
            <Button variant="primary" onClick={() => void run()} disabled={running}>
              {failed ? 'Réessayer' : 'Importer'}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={onClose}>
            Terminer
          </Button>
        )}
      </div>
    </Dialog>
  )
}

/** Ce que l'analyse a trouvé, dès qu'elle est finie. */
function Recap({ document: { id, title } }: { document: CourseDocument }) {
  const details = useAnalysis(id).data
  if (!details) return null
  const { analysis } = details
  return (
    <div className="mt-1 space-y-1 text-sm">
      <p className={analysis.state === 'FAILED' ? 'text-danger' : 'text-soft'}>
        {isWaiting(analysis) ? progressText(analysis) : analysis.state === 'FAILED' ? analysis.error : `Analyse terminée : ${summary(details)}. À relire avant de s’en servir.`}
      </p>
      <p className="flex flex-wrap gap-x-5">
        <Link to={`/documents/${id}`} aria-label={`Ouvrir le document ${title}`} className="text-primary underline underline-offset-4">
          Ouvrir le document
        </Link>
        {analysis.state === 'TO_REVIEW' && (
          <Link to={`/documents/${id}/analyse`} aria-label={`Relire l’analyse de ${title}`} className="text-primary underline underline-offset-4">
            Relire l’analyse
          </Link>
        )}
      </p>
    </div>
  )
}
