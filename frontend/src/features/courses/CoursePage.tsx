import { useEffect, useRef } from 'react'
import { MessagesSquare } from 'lucide-react'
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router'
import { LoadError, Loading, Page } from '../../components/Page'
import type { Course } from '../../lib/types'
import { useStudyTime } from '../activity/activity'
import { DocumentsSection } from '../documents/DocumentsSection'
import { ExercisesView } from '../exercises/ExercisesView'
import { NotesPanel } from '../notes/NotesPanel'
import { ProgressView } from '../progress/ProgressView'
import { QuizView } from '../quiz/QuizView'
import { FlashcardsView } from '../study/FlashcardsView'
import { SummaryView } from '../study/SummaryView'
import { VisualsView } from '../visuals/VisualsView'
import { CourseActions } from './CourseActions'
import { useCourse, useOutline } from './courses'
import { phone } from '../../lib/phone'

const views = [
  { path: '', label: 'Contenu' },
  { path: '/synthese', label: 'Synthèse' },
  { path: '/visuels', label: 'Compréhension visuelle' },
  { path: '/qcm', label: 'QCM' },
  { path: '/exercices', label: 'Exercices' },
  { path: '/flashcards', label: 'Flashcards' },
  { path: '/progression', label: 'Progression' },
]

export function CoursePage() {
  const { courseId = '' } = useParams()
  const course = useCourse(courseId)
  if (course.isPending) return <Loading />
  if (course.isError) return <LoadError error={course.error} retry={() => void course.refetch()} />
  return <CourseDetails course={course.data} />
}

function CourseDetails({ course }: { course: Course }) {
  const navigate = useNavigate()
  const { view } = useParams()
  useStudyTime(course.id)
  const parts = useRef<HTMLElement>(null)
  // Sur un petit écran, les onglets défilent : celui qui est ouvert reste visible.
  useEffect(() => void parts.current?.querySelector('[aria-current]')?.scrollIntoView?.({ inline: 'center', block: 'nearest' }))
  const outline = useOutline(course.subjectId)
  if (outline.isPending) return <Loading />
  if (outline.isError) return <LoadError error={outline.error} retry={() => void outline.refetch()} />
  const { subject, chapters } = outline.data
  const chapter = chapters.find((c) => c.id === course.chapterId)
  const subjectUrl = `/matieres/${subject.id}`

  return (
    <Page
      title={course.title}
      above={
        <p className="mb-3 text-soft">
          <Link to={subjectUrl} className="underline-offset-4 hover:underline">
            {subject.name}
          </Link>
          {chapter && <span>, {chapter.title}</span>}
        </p>
      }
      actions={<CourseActions course={course} chapters={chapters} onDeleted={() => void navigate(subjectUrl)} />}
    >
      <nav ref={parts} aria-label="Parties du cours" className="-mt-2 mb-8 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
        {views.map(({ path, label }) => (
          <NavLink
            key={path}
            to={`/cours/${course.id}${path}`}
            end
            className={({ isActive }) =>
              `flex min-h-11 shrink-0 items-center border-b-2 px-3 ${isActive ? 'border-primary font-semibold text-primary' : 'border-transparent text-soft hover:text-ink'}`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      {view === 'synthese' ? (
        <SummaryView courseId={course.id} />
      ) : view === 'visuels' ? (
        <VisualsView courseId={course.id} />
      ) : view === 'qcm' ? (
        <QuizView courseId={course.id} />
      ) : view === 'exercices' ? (
        <ExercisesView courseId={course.id} />
      ) : view === 'flashcards' ? (
        <FlashcardsView courseId={course.id} />
      ) : view === 'progression' ? (
        <ProgressView courseId={course.id} />
      ) : (
        <Content course={course} />
      )}
    </Page>
  )
}

function Content({ course }: { course: Course }) {
  const [params] = useSearchParams()
  return (
    <>
      {!phone && (
        <p className="mb-6">
          <Link to={`/assistant?cours=${course.id}`} className="inline-flex items-center gap-2 text-primary underline underline-offset-4">
            <MessagesSquare size={18} aria-hidden /> Poser une question sur ce cours
          </Link>
        </p>
      )}
      {course.description && <p className="mb-10 max-w-prose whitespace-pre-line">{course.description}</p>}
      <div className="space-y-8">
        <DocumentsSection courseId={course.id} />
        <section aria-labelledby="notes">
          <h2 id="notes" className="mb-3 text-xl font-semibold">
            Notes
          </h2>
          <NotesPanel courseId={course.id} initialNoteId={params.get('note')} />
        </section>
      </div>
    </>
  )
}
