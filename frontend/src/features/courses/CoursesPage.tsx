import { useState } from 'react'
import { Link } from 'react-router'
import { TextField } from '../../components/Field'
import { Empty, LoadError, Loading, Page } from '../../components/Page'
import { searchable } from '../../lib/format'
import { SubjectIcon } from '../subjects/appearance'
import { useSubjects } from '../subjects/subjects'
import { useCourses } from './courses'

/** Tous les cours des matières actives, avec une recherche. */
export function CoursesPage() {
  const [query, setQuery] = useState('')
  const subjects = useSubjects()
  const courses = useCourses()

  if (subjects.isPending || courses.isPending) return <Loading />
  if (subjects.isError) return <LoadError error={subjects.error} retry={() => void subjects.refetch()} />
  if (courses.isError) return <LoadError error={courses.error} retry={() => void courses.refetch()} />

  const words = searchable(query).split(/\s+/).filter(Boolean)
  const groups = subjects.data
    .map((subject) => ({
      subject,
      courses: courses.data.filter((course) => {
        const text = searchable(`${course.title} ${course.description} ${subject.name}`)
        return course.subjectId === subject.id && words.every((word) => text.includes(word))
      }),
    }))
    .filter((group) => group.courses.length > 0)

  return (
    <Page title="Mes cours">
      {courses.data.length === 0 ? (
        <Empty title="Aucun cours pour l’instant">
          Un cours s’ajoute depuis sa matière.{' '}
          <Link to="/matieres" className="text-primary underline underline-offset-4">
            Ouvrir mes matières
          </Link>
        </Empty>
      ) : (
        <>
          <div className="mb-8 max-w-md">
            <TextField label="Rechercher un cours" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div aria-live="polite">{groups.length === 0 && <p>Aucun cours ne correspond à « {query} ».</p>}</div>
          <div className="space-y-8">
            {groups.map(({ subject, courses: list }) => (
              <section key={subject.id}>
                <h2 className="mb-2 flex items-center gap-2.5 text-lg font-semibold">
                  <SubjectIcon icon={subject.icon} color={subject.color} size={20} />
                  {subject.name}
                </h2>
                <ul>
                  {list.map((course) => (
                    <li key={course.id}>
                      <Link to={`/cours/${course.id}`} className="block rounded-md px-2 py-2.5 font-medium hover:bg-panel">
                        {course.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </Page>
  )
}
