import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Empty, LoadError, Loading, Page } from '../../components/Page'
import { count, dateTime, decimal, duration } from '../../lib/format'
import type { CourseProgress, ExamSummary, Progress, Subject } from '../../lib/types'
import { examState, useExams } from '../exams/exams'
import { SubjectIcon } from '../subjects/appearance'
import { useSubjects } from '../subjects/subjects'
import { Misses, Planning, Rules, Skills, StatusBar, Weeks } from './parts'
import { percent, reasonText, statusCounts, statuses, statusLabel, useProgress } from './progress'

export function StatisticsPage() {
  const progress = useProgress()
  const subjects = useSubjects()
  const exams = useExams()
  if (progress.isPending || subjects.isPending || exams.isPending) return <Loading />
  if (progress.isError) return <LoadError error={progress.error} retry={() => void progress.refetch()} />
  if (subjects.isError) return <LoadError error={subjects.error} retry={() => void subjects.refetch()} />
  if (exams.isError) return <LoadError error={exams.error} retry={() => void exams.refetch()} />
  return (
    <Page title="Statistiques">
      {progress.data.courses.length === 0 ? (
        <Empty
          title="Pas encore de cours"
          action={
            <Link to="/matieres" className="text-primary underline underline-offset-4">
              Aller à mes matières
            </Link>
          }
        >
          Tes résultats apparaîtront ici dès que tu auras un cours et que tu t’entraîneras.
        </Empty>
      ) : (
        <Overview progress={progress.data} subjects={subjects.data} exams={exams.data.filter((e) => e.finishedAt)} />
      )}
    </Page>
  )
}

function Overview({ progress: { courses, weeks, misses, planned }, subjects, exams }: { progress: Progress; subjects: Subject[]; exams: ExamSummary[] }) {
  const title = (id: string) => courses.find((c) => c.courseId === id)?.title
  const graded = exams.filter((e) => e.grade !== null)
  const mean = graded.reduce((sum, e) => sum + (e.grade ?? 0), 0) / graded.length
  const strong = courses.filter((c) => c.standing.strong)
  const weak = courses.filter((c) => c.standing.weak)
  return (
    <div className="space-y-14">
      <Section id="statuts" title="Où en sont tes cours">
        <StatusBar courses={courses} large />
        <dl className="mt-4 mb-5 flex flex-wrap gap-x-8 gap-y-3">
          {statuses.map(({ value, label, color }) => (
            <div key={value} className="flex items-baseline gap-2">
              <dt className="order-last">{label}</dt>
              <dd className="flex items-baseline gap-2 text-2xl font-semibold tabular-nums">
                <span aria-hidden className={`size-3 rounded-full ${color}`} />
                {courses.filter((c) => c.standing.status === value).length}
              </dd>
            </div>
          ))}
        </dl>
        <Rules />
      </Section>
      <Section id="matieres" title="Par matière">
        <ul className="divide-y divide-line">
          {subjects.map((subject) => {
            const own = courses.filter((c) => c.subjectId === subject.id)
            return own.length > 0 && <SubjectRow key={subject.id} subject={subject} courses={own} />
          })}
        </ul>
      </Section>
      <div className="grid gap-x-14 gap-y-14 lg:grid-cols-2">
        <Section id="lacunes" title="Lacunes">
          {weak.length + misses.length === 0 && (
            <p className="text-soft">Rien à signaler. Une lacune apparaît sous 60&nbsp;% de réussite, à partir de 5 réponses, ou après deux échecs de suite.</p>
          )}
          <CourseList courses={weak} />
          {misses.length > 0 && (
            <>
              <h3 className="mt-5 mb-1 font-medium">Erreurs répétées</h3>
              <Misses misses={misses.slice(0, 8)} courseTitle={title} />
            </>
          )}
        </Section>
        <Section id="points-forts" title="Points forts">
          {strong.length === 0 && <p className="text-soft">Un cours apparaît ici à partir de 85&nbsp;% de réussite et de 10 réponses.</p>}
          <CourseList courses={strong} />
        </Section>
        <Section id="reussite" title="Moyennes par niveau">
          <Skills courses={courses} />
        </Section>
        <Section id="examens" title="Examens blancs">
          {exams.length === 0 ? (
            <p className="text-soft">
              Aucun examen terminé.{' '}
              <Link to="/examens" className="text-primary underline underline-offset-4">
                Préparer un examen
              </Link>
            </p>
          ) : (
            <>
              {graded.length > 1 && (
                <p>
                  Moyenne : {decimal(mean)} sur 20, pour {graded.length} examens
                </p>
              )}
              <ul className="divide-y divide-line">
                {exams.slice(0, 6).map((exam) => (
                  <Row key={exam.id} to={`/examens/${exam.id}`} title={exam.title}>
                    {examState(exam)}, {dateTime(exam.startedAt)}
                  </Row>
                ))}
              </ul>
            </>
          )}
        </Section>
        <Section id="planning" title="Planning des 7 prochains jours">
          <Planning planned={planned} courseTitle={title} />
        </Section>
        <Section id="semaines" title="8 dernières semaines">
          <Weeks weeks={weeks} />
        </Section>
      </div>
    </div>
  )
}

function SubjectRow({ subject, courses }: { subject: Subject; courses: CourseProgress[] }) {
  return (
    <li>
      <details>
        <summary className="cursor-pointer rounded-md py-3">
          <span className="inline-flex w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-3 align-middle">
            <SubjectIcon icon={subject.icon} color={subject.color} size={18} />
            <span className="font-medium">{subject.name}</span>
            <span className="text-sm text-soft">
              {statusCounts(courses)}
            </span>
          </span>
          <span className="mt-2 block">
            <StatusBar courses={courses} />
          </span>
        </summary>
        <ul className="pb-3 pl-4">
          {courses.map(({ courseId, title, standing, seconds }) => (
            <Row key={courseId} to={`/cours/${courseId}/progression`} title={title}>
              {[statusLabel(standing.status), standing.reasons.length > 0 && reasonText(standing), count(standing.answers, 'réponse'), duration(seconds)]
                .filter(Boolean)
                .join(', ')}
            </Row>
          ))}
        </ul>
      </details>
    </li>
  )
}

function CourseList({ courses }: { courses: CourseProgress[] }) {
  return (
    <ul>
      {courses.map(({ courseId, title, standing: { recentPoints, recentAnswers } }) => (
        <Row key={courseId} to={`/cours/${courseId}/progression`} title={title}>
          {percent(recentPoints, recentAnswers)} sur les {recentAnswers} dernières réponses
        </Row>
      ))}
    </ul>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0">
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
        <span className="block font-medium wrap-anywhere underline-offset-4 group-hover:underline">{title}</span>
        <span className="block text-sm text-soft">{children}</span>
      </Link>
    </li>
  )
}
