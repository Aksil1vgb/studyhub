import { ArrowLeft, ExternalLink, NotebookPen } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button } from '../../components/Button'
import { HistoryArrows } from '../../components/HistoryArrows'
import { LoadError, Loading, useDocumentTitle } from '../../components/Page'
import type { CourseDocument } from '../../lib/types'
import { useStudyTime } from '../activity/activity'
import { AnalysisLink } from '../analysis/AnalysisLink'
import { useCourse } from '../courses/courses'
import { NotesPanel } from '../notes/NotesPanel'
import { NotificationBell } from '../notifications/NotificationBell'
import { DocumentActions } from './DocumentActions'
import { DocumentView } from './DocumentView'
import { isText, pdfUrl, useDocument, useReadingLog } from './documents'
import { phone } from '../../lib/phone'

export default function DocumentPage() {
  const { documentId = '' } = useParams()
  const [params] = useSearchParams()
  const page = params.get('page')
  const document = useDocument(documentId)
  if (document.isPending) return <Loading />
  if (document.isError) return <LoadError error={document.error} retry={() => void document.refetch()} />
  return <Reader key={`${documentId} ${page}`} document={document.data} page={Number(page) || (document.data.lastPage ?? 1)} />
}

function Reader({ document, page }: { document: CourseDocument; page: number }) {
  const navigate = useNavigate()
  // Le document a été ouvert depuis la correction d'une question.
  const { quizUrl } = (useLocation().state ?? {}) as { quizUrl?: string }
  const course = useCourse(document.courseId)
  const [notesOpen, setNotesOpen] = useState(false)
  const courseUrl = `/cours/${document.courseId}`
  useDocumentTitle(document.title)
  useStudyTime(document.courseId)
  const onPage = useReadingLog(document)

  return (
    <div className="flex h-[calc(100dvh-3.5rem-var(--reprise,0px))] flex-col md:h-dvh">
      <header className="flex flex-wrap items-center gap-2 sm:flex-nowrap border-b border-line px-3 py-2 sm:px-5">
        {quizUrl && (
          <Link
            to={quizUrl}
            className="inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-2 rounded-md bg-primary px-3.5 font-medium text-on-primary hover:opacity-90 sm:order-1 sm:w-auto"
          >
            <ArrowLeft size={18} aria-hidden /> Retour au QCM
          </Link>
        )}
        <HistoryArrows />
        <div className="min-w-0 flex-1">
          <Link to={courseUrl} className="flex items-center gap-1.5 text-sm text-soft underline-offset-4 hover:underline">
            <ArrowLeft size={15} aria-hidden className="shrink-0" />
            <span className="truncate">{course.data?.title ?? 'Retour au cours'}</span>
          </Link>
          <h1 className="truncate text-lg font-semibold">{document.title}</h1>
        </div>
        {!isText(document) && !phone && (
          <a
            href={pdfUrl(document.id)}
            target="_blank"
            rel="noreferrer"
            title="Ouvrir dans un onglet, pour imprimer ou chercher un mot"
            aria-label="Ouvrir dans un onglet, pour imprimer ou chercher un mot"
            className="grid size-10 place-items-center rounded-md text-soft hover:bg-hover hover:text-ink"
          >
            <ExternalLink size={19} aria-hidden />
          </a>
        )}
        <AnalysisLink documentId={document.id} />
        <Button aria-pressed={notesOpen} className={notesOpen ? 'bg-hover!' : ''} onClick={() => setNotesOpen(!notesOpen)}>
          <NotebookPen size={18} aria-hidden /> Notes
        </Button>
        <DocumentActions document={document} onDeleted={() => void navigate(courseUrl)} />
        {/* Sur un écran étroit, le titre a besoin de la place. */}
        <div className="order-2 max-sm:hidden">
          <NotificationBell />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className={`min-w-0 flex-1 flex-col ${notesOpen ? 'hidden lg:flex' : 'flex'}`}>
          <DocumentView document={document} initialPage={page} onPage={onPage} />
        </div>
        {notesOpen && (
          <aside aria-label="Notes du cours" className="w-full overflow-y-auto border-line p-4 lg:w-96 lg:border-l">
            <NotesPanel courseId={document.courseId} />
          </aside>
        )}
      </div>
    </div>
  )
}
