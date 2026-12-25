import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { Menu, type MenuItem } from '../../components/Menu'
import { api } from '../../lib/api'
import type { Chapter, Course } from '../../lib/types'
import { useOrganisationMutation } from '../subjects/subjects'
import { CourseDialog } from './CourseDialog'

interface Props {
  course: Course
  chapters: Chapter[]
  /** Actions propres à la page, par exemple « Monter » et « Descendre ». */
  extraItems?: MenuItem[]
  onDeleted?: () => void
}

export function CourseActions({ course, chapters, extraItems = [], onDeleted }: Props) {
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const close = () => setDialog(null)
  const remove = useOrganisationMutation(() => api('DELETE', `/courses/${course.id}`))
  return (
    <>
      <Menu
        label={`Actions pour ${course.title}`}
        items={[
          { label: 'Modifier', onSelect: () => setDialog('edit') },
          ...extraItems,
          { label: 'Supprimer', danger: true, onSelect: () => setDialog('delete') },
        ]}
      />
      {dialog === 'edit' && <CourseDialog subjectId={course.subjectId} chapters={chapters} course={course} onClose={close} />}
      {dialog === 'delete' && (
        <FormDialog
          title={`Supprimer « ${course.title} » ?`}
          submitLabel="Supprimer définitivement"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={close}
          onSubmit={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                close()
                onDeleted?.()
              },
            })
          }
        >
          <p>Ses documents, ses notes, sa synthèse, ses visuels, ses QCM, ses exercices et ses flashcards seront supprimés aussi. Cette action est irréversible.</p>
        </FormDialog>
      )}
    </>
  )
}
