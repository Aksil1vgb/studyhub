import { useState } from 'react'
import { Button } from '../../components/Button'
import { Dialog, FormDialog } from '../../components/Dialog'
import { SelectField, TextArea, TextField } from '../../components/Field'
import { LoadError, Loading } from '../../components/Page'
import { ApiError } from '../../lib/api'
import type { CompleteExercise, ExerciseDifficulty } from '../../lib/types'
import { difficulties, useCompleteExercise, useRefuseCorrection, useSaveExercise } from './exercises'

interface Props {
  courseId: string
  exerciseId?: string
  onClose: () => void
  onSaved?: (id: string) => void
}

export function ExerciseDialog(props: Props) {
  return props.exerciseId ? <Existing {...props} exerciseId={props.exerciseId} /> : <Form {...props} exercise={null} />
}

function Existing(props: Props & { exerciseId: string }) {
  const exercise = useCompleteExercise(props.exerciseId)
  if (exercise.data) return <Form {...props} exercise={exercise.data} />
  return (
    <Dialog title="Modifier l’exercice" onClose={props.onClose}>
      {exercise.isError ? <LoadError error={exercise.error} retry={() => void exercise.refetch()} /> : <Loading />}
    </Dialog>
  )
}

function Form({ courseId, exerciseId, exercise, onClose, onSaved }: Props & { exercise: CompleteExercise | null }) {
  const [text, setText] = useState({
    title: exercise?.title ?? '',
    statement: exercise?.statement ?? '',
    notions: exercise?.notions.join(', ') ?? '',
    hint: exercise?.guide.hint ?? '',
    method: exercise?.guide.method ?? '',
    solution: exercise?.guide.solution ?? '',
    mistakes: exercise?.guide.mistakes ?? '',
  })
  const [difficulty, setDifficulty] = useState<ExerciseDifficulty | ''>(exercise?.difficulty ?? '')
  const save = useSaveExercise(courseId, exerciseId)
  const refuse = useRefuseCorrection(exerciseId ?? '')
  const fields = save.error instanceof ApiError ? save.error.fields : {}
  // Une erreur sur une notion porte son rang, par exemple « notions[2] ».
  const notionsError = Object.entries(fields).find(([name]) => name.startsWith('notions'))?.[1]
  const field = (name: keyof typeof text) => ({
    value: text[name],
    error: name === 'notions' ? notionsError : fields[name],
    onChange: (event: { target: { value: string } }) => setText({ ...text, [name]: event.target.value }),
  })
  return (
    <FormDialog
      title={exercise ? 'Modifier l’exercice' : 'Nouvel exercice'}
      submitLabel="Enregistrer"
      pending={save.isPending}
      error={Object.keys(fields).length ? null : (save.error ?? refuse.error)}
      onClose={onClose}
      onSubmit={() =>
        save.mutate(
          { ...text, notions: text.notions.split(',').map((n) => n.trim()).filter(Boolean), difficulty: difficulty || null },
          {
            onSuccess: ({ id }) => {
              onClose()
              onSaved?.(id)
            },
          },
        )
      }
    >
      <TextField label="Titre" {...field('title')} />
      <TextArea label="Énoncé" rows={7} {...field('statement')} />
      <SelectField label="Difficulté" value={difficulty} onChange={(event) => setDifficulty(event.target.value as ExerciseDifficulty | '')}>
        <option value="">Non précisée</option>
        {difficulties.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <TextField label="Notions (facultatif)" hint="Séparées par des virgules." {...field('notions')} />
      <TextArea label="Indice (facultatif)" {...field('hint')} />
      <TextArea label="Correction (facultative)" rows={6} {...field('solution')} />
      <TextArea label="Méthode (facultative)" {...field('method')} />
      <TextArea label="Erreurs classiques (facultatif)" {...field('mistakes')} />
      {exercise?.correction && !refuse.isSuccess && (
        <div className="space-y-2 rounded-lg bg-panel p-4">
          <p>
            Correction de l’enseignant retrouvée dans « {exercise.correction.title} », page {exercise.correction.pageStart}.
          </p>
          <Button disabled={refuse.isPending} onClick={() => refuse.mutate(undefined)}>
            Ce n’est pas la bonne, la retirer
          </Button>
        </div>
      )}
    </FormDialog>
  )
}
