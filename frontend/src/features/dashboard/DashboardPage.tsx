import { Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import { Empty, LoadError, Loading, Page } from '../../components/Page'
import { count, dateTime } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { Course, CourseDocument, Subject } from '../../lib/types'
import { useAnalyses } from '../analysis/analysis'
import { useBackupStatus } from '../backup/backup'
import { useCourses } from '../courses/courses'
import { useDocumentCounts, useRecentDocuments } from '../documents/documents'
import { examState, useExams } from '../exams/exams'
import { statuses, useProgress } from '../progress/progress'
import { useRecentNotes } from '../notes/notes'
import { useToday } from '../study/study'
import { SubjectDialog } from '../subjects/SubjectDialog'
import { useSubjects } from '../subjects/subjects'
import { StudyWeek } from './StudyWeek'

const BACKUP_REMINDER_DAYS = 14

/** Uniquement des données enregistrées : rien n'est estimé. */
export function DashboardPage() {
  const subjects = useSubjects()
  const courses = useCourses()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  if (subjects.isPending || courses.isPending) return <Loading />
  if (subjects.isError) return <LoadError error={subjects.error} retry={() => void subjects.refetch()} />
  if (courses.isError) return <LoadError error={courses.error} retry={() => void courses.refetch()} />
  return (
    <>
      {subjects.data.length === 0 ? (
        <Welcome onCreate={() => setCreating(true)} />
      ) : (
        <Overview subjects={subjects.data} courses={courses.data} />
      )}
      {/* Ici et non dans l'accueil vide, qui disparaît dès que la matière existe, avant l'ouverture de sa page. */}
      {creating && <SubjectDialog onClose={() => setCreating(false)} onSaved={(s) => void navigate(`/matieres/${s.id}`)} />}
    </>
  )
}

function Welcome({ onCreate }: { onCreate: () => void }) {
  if (phone) {
    return (
      <Page title="Tableau de bord">
        <Empty title="Aucune matière">La sauvegarde copiée est vide. Ajoute tes cours sur l’ordinateur, puis mets-les à jour depuis les réglages.</Empty>
      </Page>
    )
  }
  return (
    <Page title="Tableau de bord">
      <Empty
        title="Commence par une matière"
        action={
          <Button variant="primary" onClick={onCreate}>
            <Plus size={18} aria-hidden /> Nouvelle matière
          </Button>
        }
      >
        Crée une matière, ajoute un cours, puis importe tes documents. Si tu as déjà une sauvegarde, restaure-la depuis les paramètres.
      </Empty>
    </Page>
  )
}

function Overview({ subjects, courses }: { subjects: Subject[]; courses: Course[] }) {
  const documents = useRecentDocuments()
  const notes = useRecentNotes()
  const counts = useDocumentCounts().data
  const analyses = useAnalyses().data
  const due = useToday().data?.questions.length ?? 0
  const exam = useExams().data?.find((e) => !e.finishedAt)
  const progress = useProgress().data?.courses
  const started = progress?.some((c) => c.standing.status !== 'NOT_STARTED')
  const documentTotal = courses.reduce((sum, course) => sum + (counts?.[course.id] ?? 0), 0)
  const courseTitle = (id: string) => courses.find((c) => c.id === id)?.title
  // Un cours dont la matière est archivée n'est plus dans les listes : on ne propose pas de le reprendre.
  const readings = documents.data?.filter((d) => courseTitle(d.courseId)) ?? []
  const recentNotes = notes.data?.filter((n) => courseTitle(n.courseId)) ?? []

  const toReview = courses
    .map((course) => ({ course, total: analyses?.filter((a) => a.courseId === course.id && a.state === 'TO_REVIEW').length ?? 0 }))
    .filter(({ total }) => total > 0)

  return (
    <Page title="Tableau de bord">
      <p className="-mt-5 mb-10 text-soft">
        {[count(subjects.length, 'matière'), count(courses.length, 'cours', 'cours'), counts && count(documentTotal, 'document')]
          .filter(Boolean)
          .join(', ')}
      </p>
      <BackupReminder hasContent={courses.length > 0} />
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-12">
          {exam && (
            <Section id="examen" title="Examen en cours">
              <ul>
                <Row to={`/examens/${exam.id}`} title={exam.title}>
                  {examState(exam)}. Le temps continue.
                </Row>
              </ul>
            </Section>
          )}
          {due > 0 && (
            <Section id="reviser" title="À réviser aujourd’hui">
              <ul>
                <Row to="/revisions" title="Commencer les révisions du jour">
                  {count(due, 'carte')}
                </Row>
              </ul>
            </Section>
          )}
          <Section id="reprendre" title="Reprendre la lecture">
            {documents.isError && <LoadError error={documents.error} retry={() => void documents.refetch()} />}
            {documents.isSuccess && readings.length === 0 && (
              <p className="text-soft">
                Les documents que tu ouvres apparaîtront ici.{' '}
                <Link to="/cours" className="text-primary underline underline-offset-4">
                  Choisir un cours
                </Link>
              </p>
            )}
            <ul>
              {readings.map((document) => (
                <Row key={document.id} to={`/documents/${document.id}`} title={document.title}>
                  {[courseTitle(document.courseId), readingPlace(document)].filter(Boolean).join(', ')}
                </Row>
              ))}
            </ul>
          </Section>
          {toReview.length > 0 && (
            <Section id="relire" title="Documents à relire">
              <ul>
                {toReview.slice(0, 5).map(({ course, total }) => (
                  <Row key={course.id} to={`/cours/${course.id}`} title={course.title}>
                    {count(total, 'document lu automatiquement attend', 'documents lus automatiquement attendent')} ta validation
                  </Row>
                ))}
              </ul>
            </Section>
          )}
          {recentNotes.length > 0 && (
            <Section id="notes" title="Notes récentes">
              <ul>
                {recentNotes.map((note) => (
                  <Row key={note.id} to={`/cours/${note.courseId}?note=${note.id}`} title={note.title || 'Note sans titre'}>
                    {courseTitle(note.courseId)}, modifiée le {dateTime(note.updatedAt)}
                  </Row>
                ))}
              </ul>
            </Section>
          )}
        </div>
        <div className="space-y-12">
          <Section id="temps" title="Temps d’étude">
            <StudyWeek subjects={subjects} courses={courses} />
          </Section>
          {started && (
            <Section id="progression" title="Progression">
              <ul className="mb-3 space-y-1.5">
                {statuses.map(({ value, label, color }) => {
                  const total = progress?.filter((c) => c.standing.status === value).length ?? 0
                  return (
                    total > 0 && (
                      <li key={value} className="flex items-center gap-2.5">
                        <span aria-hidden className={`size-2.5 rounded-full ${color}`} />
                        <span className="flex-1">{label}</span>
                        <span className="text-soft tabular-nums">{count(total, 'cours', 'cours')}</span>
                      </li>
                    )
                  )
                })}
              </ul>
              <Link to="/statistiques" className="text-primary underline underline-offset-4">
                Voir les statistiques
              </Link>
            </Section>
          )}
        </div>
      </div>
    </Page>
  )
}

function readingPlace({ lastPage, pageCount }: CourseDocument): string | undefined {
  return pageCount && lastPage ? `page ${lastPage} sur ${pageCount}` : undefined
}

function BackupReminder({ hasContent }: { hasContent: boolean }) {
  const status = useBackupStatus()
  // Instant figé à l'ouverture de la page : l'affichage ne doit pas dépendre du moment du rendu.
  const [now] = useState(() => Date.now())
  if (phone || !status.data || !hasContent) return null
  const last = status.data.lastBackupAt
  const days = last ? Math.floor((now - Date.parse(last)) / 86_400_000) : null
  if (days !== null && days < BACKUP_REMINDER_DAYS) return null
  return (
    <p className="mb-10 rounded-lg bg-panel px-4 py-3">
      {days === null ? 'Tes données n’ont encore aucune sauvegarde.' : `Ta dernière sauvegarde date de ${days} jours.`}{' '}
      <Link to="/parametres" className="text-primary underline underline-offset-4">
        Faire une sauvegarde
      </Link>
    </p>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-3 text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Row({ to, title, children }: { to: string; title: string; children: ReactNode }) {
  return (
    <li>
      <Link to={to} className="group -mx-2 block rounded-md px-2 py-2.5 hover:bg-panel">
        <span className="block truncate font-medium underline-offset-4 group-hover:underline">{title}</span>
        <span className="block truncate text-sm text-soft">{children}</span>
      </Link>
    </li>
  )
}
