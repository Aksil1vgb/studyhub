import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { Dialog, FormDialog } from '../../components/Dialog'
import { LoadError, Loading } from '../../components/Page'
import { count } from '../../lib/format'
import type { CourseDocument, DocumentRole } from '../../lib/types'
import { useAnalyses } from '../analysis/analysis'
import { useDocuments } from '../documents/documents'

interface Props {
  courseId: string
  title: string
  /** Rôles cochés au départ. Sans document de ces rôles, tout est coché. */
  roles: DocumentRole[]
  /** Rôles absents de la liste. */
  hidden?: DocumentRole[]
  pending: boolean
  error: unknown
  before: ReactNode
  after?: ReactNode
  onClose: () => void
  onSubmit: (documentIds: string[]) => void
}

/** Choix parmi les documents validés du cours. */
export function DocumentsDialog(props: Props) {
  const { courseId, title, hidden = [], onClose } = props
  const documents = useDocuments(courseId)
  const analyses = useAnalyses()
  if (documents.isError || analyses.isError) {
    return (
      <Dialog title={title} onClose={onClose}>
        <LoadError error={documents.error ?? analyses.error} retry={() => void Promise.all([documents.refetch(), analyses.refetch()])} />
      </Dialog>
    )
  }
  if (!documents.data || !analyses.data) {
    return (
      <Dialog title={title} onClose={onClose}>
        <Loading />
      </Dialog>
    )
  }
  const validated = documents.data.filter(
    (d) => !hidden.includes(d.role) && analyses.data.some((a) => a.documentId === d.id && a.state === 'VALIDATED'),
  )
  if (validated.length === 0) {
    return (
      <Dialog title={title} onClose={onClose}>
        <p>StudyHub lit seulement les documents que tu as validés, et ce cours n’en a aucun à lire. Importe un document, ou valide ceux qui attendent ta relecture.</p>
        <div className="mt-6 flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
          <Link to={`/cours/${courseId}`} className="text-primary underline underline-offset-4">
            Voir les documents du cours
          </Link>
          <Button onClick={onClose}>Fermer</Button>
        </div>
      </Dialog>
    )
  }
  return <Choice {...props} documents={validated} />
}

function Choice({ title, roles, pending, error, before, after, onClose, onSubmit, documents }: Props & { documents: CourseDocument[] }) {
  const usual = documents.filter((d) => roles.includes(d.role))
  const [chosen, setChosen] = useState(() => (usual.length ? usual : documents).map((d) => d.id))
  return (
    <FormDialog
      title={title}
      submitLabel="Commencer"
      pending={pending || chosen.length === 0}
      error={error}
      onClose={onClose}
      onSubmit={() => onSubmit(chosen)}
    >
      {before}
      <fieldset className="space-y-1">
        <legend className="mb-1 font-medium">Documents à lire</legend>
        {documents.map(({ id, title, pageCount }) => (
          <label key={id} className="flex min-h-10 items-center gap-3">
            <input
              type="checkbox"
              checked={chosen.includes(id)}
              onChange={(event) => setChosen(event.target.checked ? [...chosen, id] : chosen.filter((c) => c !== id))}
              className="size-5 shrink-0 accent-primary"
            />
            <span className="wrap-anywhere">
              {title}
              {pageCount != null && <span className="text-soft">, {count(pageCount, 'page')}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {after}
    </FormDialog>
  )
}
