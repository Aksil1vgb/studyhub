import { closestCenter, DndContext, PointerSensor, useDroppable, useSensor, useSensors, type DragEndEvent, type DragOverEvent } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Plus, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Button } from '../../components/Button'
import { Empty, LoadError, Loading, Page } from '../../components/Page'
import type { MenuItem } from '../../components/Menu'
import { errorMessage } from '../../lib/api'
import { count } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { Chapter, Course, Outline } from '../../lib/types'
import { useDocumentCounts } from '../documents/documents'
import { StatusBar } from '../progress/parts'
import { statusCounts, statusLabel, useProgress } from '../progress/progress'
import { PreparationDialog } from '../quiz/PreparationDialog'
import { PreparationStatus } from '../quiz/PreparationStatus'
import { SubjectIcon } from '../subjects/appearance'
import { SubjectActions } from '../subjects/SubjectActions'
import { ChapterActions } from './ChapterActions'
import { ChapterDialog } from './ChapterDialog'
import { CourseActions } from './CourseActions'
import { CourseDialog } from './CourseDialog'
import { useArrangeCourses, useOutline } from './courses'
import { groupCourses, groupKey, moveCourse, stepCourse, type Group } from './grouping'

export function SubjectPage() {
  const { subjectId = '' } = useParams()
  const outline = useOutline(subjectId)
  if (outline.isPending) return <Loading />
  if (outline.isError) return <LoadError error={outline.error} retry={() => void outline.refetch()} />
  return <SubjectOutline key={subjectId} outline={outline.data} />
}

type OpenDialog = { type: 'chapter' } | { type: 'quiz' } | { type: 'course'; chapterId: string | null } | null

function SubjectOutline({ outline }: { outline: Outline }) {
  const { subject, chapters, courses } = outline
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<OpenDialog>(null)
  const isEmpty = chapters.length === 0 && courses.length === 0

  return (
    <Page
      title={subject.name}
      above={
        <Link to={subject.archived ? '/matieres?archives' : '/matieres'} className="mb-3 inline-block text-soft underline-offset-4 hover:underline">
          {subject.archived ? 'Matières archivées' : 'Mes matières'}
        </Link>
      }
      heading={
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
          <span className="mt-1.5">
            <SubjectIcon icon={subject.icon} color={subject.color} size={30} />
          </span>
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold text-balance wrap-anywhere">{subject.name}</h1>
            {subject.description && <p className="mt-1.5 max-w-prose whitespace-pre-line text-soft">{subject.description}</p>}
          </div>
        </div>
      }
      actions={
        !phone && (
          <>
            {!subject.archived && courses.length > 0 && (
              <Button onClick={() => setDialog({ type: 'quiz' })}>
                <Sparkles size={18} aria-hidden /> Préparer les QCM
              </Button>
            )}
            <Button onClick={() => setDialog({ type: 'chapter' })}>Ajouter un chapitre</Button>
            <Button variant="primary" onClick={() => setDialog({ type: 'course', chapterId: null })}>
              <Plus size={18} aria-hidden /> Ajouter un cours
            </Button>
            <SubjectActions subject={subject} onRemoved={() => void navigate('/matieres')} />
          </>
        )
      }
    >
      {isEmpty ? (
        <Empty title="Aucun cours pour l’instant">
          {phone ? 'Les cours s’ajoutent sur l’ordinateur.' : 'Ajoute directement un cours, ou commence par les chapitres si ton enseignement en a. Tu pourras tout réorganiser ensuite.'}
        </Empty>
      ) : (
        <>
          {!subject.archived && !phone && <PreparationStatus />}
          {!subject.archived && <SubjectProgress subjectId={subject.id} />}
          <CourseBoard outline={outline} onAddCourse={(chapterId) => setDialog({ type: 'course', chapterId })} />
        </>
      )}
      {dialog?.type === 'quiz' && <PreparationDialog subjectId={subject.id} onClose={() => setDialog(null)} />}
      {dialog?.type === 'chapter' && <ChapterDialog subjectId={subject.id} onClose={() => setDialog(null)} />}
      {dialog?.type === 'course' && (
        <CourseDialog subjectId={subject.id} chapters={chapters} initialChapterId={dialog.chapterId} onClose={() => setDialog(null)} />
      )}
    </Page>
  )
}

/** Où en est la matière, d'après les résultats enregistrés. Rien n'est affiché tant qu'aucun cours n'est commencé. */
function SubjectProgress({ subjectId }: { subjectId: string }) {
  const courses = useProgress().data?.courses.filter((c) => c.subjectId === subjectId) ?? []
  if (courses.every((c) => c.standing.status === 'NOT_STARTED')) return null
  return (
    <section aria-label="Progression de la matière" className="mb-6 max-w-xl space-y-2">
      <StatusBar courses={courses} />
      <p className="flex flex-wrap justify-between gap-x-6 text-sm text-soft">
        <span>{statusCounts(courses)}</span>
        <Link to="/statistiques" className="text-primary underline underline-offset-4">
          Voir les statistiques
        </Link>
      </p>
    </section>
  )
}

function CourseBoard({ outline, onAddCourse }: { outline: Outline; onAddCourse: (chapterId: string | null) => void }) {
  const { subject, chapters } = outline
  const arrange = useArrangeCourses(subject.id)
  // Au clavier, un cours se déplace avec « Monter » et « Descendre » dans son menu.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const saved = groupCourses(outline)
  // Organisation provisoire pendant un déplacement, nulle le reste du temps.
  const [dragged, setDragged] = useState<Group[] | null>(null)
  const groups = dragged ?? saved

  // Pendant le survol, seul le changement de chapitre est appliqué ; dnd-kit anime l'ordre interne.
  function hover({ active, over }: DragOverEvent) {
    if (!over) return
    const groupOf = (id: string) => groups.findIndex((g) => groupKey(g.chapterId) === id || g.courses.some((c) => c.id === id))
    if (groupOf(String(active.id)) !== groupOf(String(over.id))) {
      setDragged(moveCourse(groups, String(active.id), String(over.id)))
    }
  }

  function drop({ active, over }: DragEndEvent) {
    const result = over ? moveCourse(groups, String(active.id), String(over.id)) : groups
    setDragged(null)
    const order = (list: Group[]) => JSON.stringify(list.map((g) => g.courses.map((c) => c.id)))
    if (over && order(result) !== order(saved)) arrange.mutate(result)
  }

  return (
    <>
      {arrange.isError && (
        <p role="alert" className="mb-4 text-danger">
          {errorMessage(arrange.error)}
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={() => setDragged(saved)}
        onDragOver={hover}
        onDragEnd={drop}
        onDragCancel={() => setDragged(null)}
      >
        <div>
          {groups.map((group) => {
            const chapter = chapters.find((c) => c.id === group.chapterId)
            // « Sans chapitre » n'apparaît que s'il contient un cours, ou comme destination pendant un déplacement.
            if (!chapter && group.courses.length === 0 && !dragged) return null
            return (
              <ChapterSection
                key={groupKey(group.chapterId)}
                group={group}
                chapter={chapter}
                chapters={chapters}
                onAddCourse={() => onAddCourse(group.chapterId)}
                step={(courseId, by) => stepCourse(saved, courseId, by)}
                onArrange={(next) => arrange.mutate(next)}
              />
            )
          })}
        </div>
      </DndContext>
    </>
  )
}

interface SectionProps {
  group: Group
  chapter: Chapter | undefined
  chapters: Chapter[]
  onAddCourse: () => void
  step: (courseId: string, by: 1 | -1) => Group[] | null
  onArrange: (groups: Group[]) => void
}

/** Comme dans un cahier : le chapitre s'écrit dans la marge, les cours à droite de la ligne rouge. */
function ChapterSection({ group, chapter, chapters, onAddCourse, step, onArrange }: SectionProps) {
  const { setNodeRef } = useDroppable({ id: groupKey(group.chapterId) })
  return (
    <section aria-label={group.title} className="grid md:grid-cols-[15rem_1fr]">
      <div className="flex items-start justify-between gap-1 pt-3 pb-1 md:pr-2 md:pb-6">
        <h2 className={`min-w-0 pt-2 text-lg leading-snug font-semibold wrap-anywhere ${chapter ? '' : 'text-soft'}`}>{group.title}</h2>
        {chapter && <ChapterActions chapter={chapter} chapters={chapters} />}
      </div>
      <div ref={setNodeRef} className="min-h-16 border-l-2 border-margin pt-3 pb-6 pl-3 md:pl-5">
        <SortableContext items={group.courses.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <ul>
            {group.courses.map((course) => (
              <CourseRow
                key={course.id}
                course={course}
                chapters={chapters}
                moves={([-1, 1] as const).map((by) => {
                  const next = step(course.id, by)
                  return { label: by === 1 ? 'Descendre' : 'Monter', disabled: !next, onSelect: () => next && onArrange(next) }
                })}
              />
            ))}
          </ul>
        </SortableContext>
        {chapter && !phone && (
          <Button variant="quiet" className="px-2!" onClick={onAddCourse} aria-label={`Ajouter un cours dans ${chapter.title}`}>
            <Plus size={16} aria-hidden /> Ajouter un cours
          </Button>
        )}
      </div>
    </section>
  )
}

function CourseRow({ course, chapters, moves }: { course: Course; chapters: Chapter[]; moves: MenuItem[] }) {
  const documentCount = useDocumentCounts().data?.[course.id] ?? 0
  const status = useProgress().data?.courses.find((c) => c.courseId === course.id)?.standing.status
  const facts = [documentCount > 0 && count(documentCount, 'document'), status && status !== 'NOT_STARTED' && statusLabel(status).toLowerCase()].filter(Boolean)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: course.id })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex items-center rounded-md hover:bg-panel ${isDragging ? 'relative z-10 bg-hover' : ''}`}
    >
      <Link to={`/cours/${course.id}`} className="group min-w-0 flex-1 px-2 py-2.5">
        <span className="block truncate font-medium underline-offset-4 group-hover:underline">{course.title}</span>
        {course.description && <span className="block truncate text-sm text-soft">{course.description}</span>}
        {facts.length > 0 && <span className="block text-sm text-soft">{facts.join(', ')}</span>}
      </Link>
      {!phone && (
        <span
          {...listeners}
          aria-hidden
          title={`Déplacer ${course.title}`}
          className="grid size-10 touch-none cursor-grab! place-items-center rounded-md text-soft hover:bg-hover hover:text-ink"
        >
          <GripVertical size={18} aria-hidden />
        </span>
      )}
      <CourseActions course={course} chapters={chapters} extraItems={moves} />
    </li>
  )
}
