import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { SelectField, TextField } from '../../components/Field'
import { ApiError } from '../../lib/api'
import type { CourseDocument, DocumentRole } from '../../lib/types'
import { useCourses } from '../courses/courses'
import { useSubjects } from '../subjects/subjects'
import { documentRoles, useSaveDocument, type DocumentInput } from './documents'

export function DocumentDialog({ document, onClose }: { document: CourseDocument; onClose: () => void }) {
  const [input, setInput] = useState<DocumentInput>({ title: document.title, role: document.role, courseId: document.courseId })
  const save = useSaveDocument(document.id)
  const courses = useCourses().data ?? []
  const subjects = useSubjects().data ?? []

  return (
    <FormDialog
      title="Modifier le document"
      submitLabel="Enregistrer"
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() => save.mutate(input, { onSuccess: onClose })}
    >
      <TextField
        label="Titre"
        maxLength={200}
        value={input.title}
        error={save.error instanceof ApiError ? save.error.fields.title : undefined}
        onChange={(e) => setInput({ ...input, title: e.target.value })}
      />
      <SelectField label="Type" value={input.role} onChange={(e) => setInput({ ...input, role: e.target.value as DocumentRole })}>
        {documentRoles.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <SelectField label="Cours" value={input.courseId} onChange={(e) => setInput({ ...input, courseId: e.target.value })}>
        {/* Absent des listes si sa matière est archivée, ou pendant leur chargement. */}
        {!courses.some((c) => c.id === document.courseId) && <option value={document.courseId}>Cours actuel</option>}
        {subjects.map((subject) => {
          const own = courses.filter((c) => c.subjectId === subject.id)
          return (
            own.length > 0 && (
              <optgroup key={subject.id} label={subject.name}>
                {own.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </optgroup>
            )
          )
        })}
      </SelectField>
    </FormDialog>
  )
}
