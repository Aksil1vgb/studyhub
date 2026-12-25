import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { SelectField, TextArea, TextField } from '../../components/Field'
import { ApiError } from '../../lib/api'
import type { Chapter, Course } from '../../lib/types'
import { useSaveCourse, type CourseInput } from './courses'

interface Props {
  subjectId: string
  chapters: Chapter[]
  course?: Course
  initialChapterId?: string | null
  onClose: () => void
}

export function CourseDialog({ subjectId, chapters, course, initialChapterId = null, onClose }: Props) {
  const [input, setInput] = useState<CourseInput>({
    title: course?.title ?? '',
    description: course?.description ?? '',
    chapterId: course ? course.chapterId : initialChapterId,
  })
  const save = useSaveCourse(subjectId, course?.id)
  const fields = save.error instanceof ApiError ? save.error.fields : {}

  return (
    <FormDialog
      title={course ? 'Modifier le cours' : 'Nouveau cours'}
      submitLabel={course ? 'Enregistrer' : 'Créer le cours'}
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() => save.mutate(input, { onSuccess: onClose })}
    >
      <TextField
        label="Titre"
        maxLength={200}
        value={input.title}
        error={fields.title}
        onChange={(e) => setInput({ ...input, title: e.target.value })}
      />
      <TextArea
        label="Description (facultative)"
        maxLength={4000}
        value={input.description}
        error={fields.description}
        onChange={(e) => setInput({ ...input, description: e.target.value })}
      />
      {chapters.length > 0 && (
        <SelectField
          label="Chapitre"
          value={input.chapterId ?? ''}
          onChange={(e) => setInput({ ...input, chapterId: e.target.value || null })}
        >
          <option value="">Sans chapitre</option>
          {chapters.map((chapter) => (
            <option key={chapter.id} value={chapter.id}>
              {chapter.title}
            </option>
          ))}
        </SelectField>
      )}
    </FormDialog>
  )
}
