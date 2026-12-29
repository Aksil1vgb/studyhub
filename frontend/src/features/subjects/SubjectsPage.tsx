import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { FolderInput, GripVertical, Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Button } from '../../components/Button'
import { Empty, LoadError, Loading, Page } from '../../components/Page'
import { dragAnnouncements, dragInstructions, useDragSensors } from '../../lib/drag'
import { errorMessage } from '../../lib/api'
import { count } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { Subject } from '../../lib/types'
import { PreparationStatus } from '../quiz/PreparationStatus'
import { colorValue, SubjectIcon } from './appearance'
import { SubjectActions } from './SubjectActions'
import { SubjectDialog } from './SubjectDialog'
import { useReorderSubjects, useSubjects } from './subjects'

export function SubjectsPage() {
  const [params] = useSearchParams()
  const archived = params.has('archives')
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  const subjects = useSubjects(archived)

  return (
    <Page
      title={archived ? 'Matières archivées' : 'Mes matières'}
      actions={
        <>
          <Link to={archived ? '/matieres' : '/matieres?archives'} className="px-2 py-2 text-soft underline-offset-4 hover:text-ink hover:underline">
            {archived ? 'Matières actives' : 'Archives'}
          </Link>
          {!archived && !phone && (
            <Link to="/ranger" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-line px-3.5 font-medium whitespace-nowrap hover:bg-hover">
              <FolderInput size={18} aria-hidden /> Ranger de nouveaux cours
            </Link>
          )}
          {!archived && !phone && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus size={18} aria-hidden /> Nouvelle matière
            </Button>
          )}
        </>
      }
    >
      {!archived && !phone && <PreparationStatus />}
      {subjects.isPending ? (
        <Loading />
      ) : subjects.isError ? (
        <LoadError error={subjects.error} retry={() => void subjects.refetch()} />
      ) : subjects.data.length === 0 ? (
        archived ? (
          <Empty title="Aucune matière archivée">Archive une matière terminée pour alléger ta liste sans perdre ses cours.</Empty>
        ) : (
          <Empty title={phone ? 'Aucune matière' : 'Commence par une matière'}>
            {phone ? 'Les matières se créent sur l’ordinateur. Mets ensuite tes cours à jour depuis les réglages.' : 'Crée une matière pour chaque enseignement de ton programme, puis ajoute ses chapitres et ses cours. Tu peux aussi déposer tes fichiers dans « Ranger de nouveaux cours » : l’IA locale propose l’organisation.'}
          </Empty>
        )
      ) : archived ? (
        <ul className="space-y-2">
          {subjects.data.map((subject) => (
            <li key={subject.id}>
              <Row subject={subject} />
            </li>
          ))}
        </ul>
      ) : (
        <SortableSubjects subjects={subjects.data} />
      )}
      {creating && <SubjectDialog onClose={() => setCreating(false)} onSaved={(s) => void navigate(`/matieres/${s.id}`)} />}
    </Page>
  )
}

function SortableSubjects({ subjects }: { subjects: Subject[] }) {
  const reorder = useReorderSubjects()
  const sensors = useDragSensors()
  const nameOf = (id: unknown) => subjects.find((s) => s.id === id)?.name ?? ''

  function drop({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const from = subjects.findIndex((s) => s.id === active.id)
    const to = subjects.findIndex((s) => s.id === over.id)
    reorder.mutate(arrayMove(subjects, from, to))
  }

  return (
    <>
      {reorder.isError && (
        <p role="alert" className="mb-4 text-danger">
          {errorMessage(reorder.error)}
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={drop}
        accessibility={{ announcements: dragAnnouncements(nameOf), screenReaderInstructions: dragInstructions }}
      >
        <SortableContext items={subjects.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {subjects.map((subject) => (
              <SortableRow key={subject.id} subject={subject} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </>
  )
}

function SortableRow({ subject }: { subject: Subject }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: subject.id })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={isDragging ? 'relative z-10 opacity-80' : ''}>
      <Row
        subject={subject}
        handle={
          !phone && (
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Déplacer ${subject.name}`}
              className="grid size-10 touch-none cursor-grab! place-items-center rounded-md text-soft hover:bg-hover hover:text-ink"
            >
              <GripVertical size={18} aria-hidden />
            </button>
          )
        }
      />
    </li>
  )
}

/** Une matière se présente comme un intercalaire de classeur : l'onglet coloré dépasse à gauche. */
function Row({ subject, handle }: { subject: Subject; handle?: ReactNode }) {
  return (
    <div className="flex items-center rounded-r-lg bg-panel pr-2" style={{ boxShadow: `inset 6px 0 0 ${colorValue(subject.color)}` }}>
      <Link to={`/matieres/${subject.id}`} className="group flex min-w-0 flex-1 items-center gap-4 py-4 pr-3 pl-6">
        <SubjectIcon icon={subject.icon} color={subject.color} size={24} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-semibold underline-offset-4 group-hover:underline">{subject.name}</span>
          {subject.description && <span className="block truncate text-soft">{subject.description}</span>}
        </span>
        <span className="shrink-0 text-soft tabular-nums">{count(subject.courseCount, 'cours', 'cours')}</span>
      </Link>
      {handle}
      <SubjectActions subject={subject} />
    </div>
  )
}
