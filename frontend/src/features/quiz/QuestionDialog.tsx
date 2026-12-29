import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { SelectField, TextArea, TextField } from '../../components/Field'
import { ApiError } from '../../lib/api'
import type { QuizChoice, QuizLevel, QuizQuestion } from '../../lib/types'
import { levels, useSaveQuestion } from './quiz'

const empty: QuizChoice = { text: '', correct: false, explanation: '' }
const MIN = 2
const MAX = 6

export function QuestionDialog({ courseId, question, onClose }: { courseId: string; question: QuizQuestion | null; onClose: () => void }) {
  const [level, setLevel] = useState<QuizLevel>(question?.level ?? 'KNOWLEDGE')
  const [statement, setStatement] = useState(question?.statement ?? '')
  // La clé suit chaque choix : en retirer un ne mélange pas les autres champs.
  const [choices, setChoices] = useState(() => (question?.choices ?? [empty, empty, empty, empty]).map((choice, key) => ({ key, ...choice })))
  const save = useSaveQuestion(courseId, question?.id)
  const fields = save.error instanceof ApiError ? save.error.fields : {}
  const known = Object.keys(fields).some((name) => name === 'statement')
  const change = (key: number, value: Partial<QuizChoice>) => setChoices(choices.map((c) => (c.key === key ? { ...c, ...value } : c)))

  return (
    <FormDialog
      title={question ? 'Modifier la question' : 'Nouvelle question'}
      submitLabel="Enregistrer"
      pending={save.isPending}
      error={known ? null : (Object.values(fields)[0] ? new Error(Object.values(fields)[0]) : save.error)}
      onClose={onClose}
      onSubmit={() =>
        save.mutate({ level, statement, choices: choices.map(({ text, correct, explanation }) => ({ text, correct, explanation })) }, { onSuccess: onClose })
      }
    >
      <SelectField label="Niveau" value={level} onChange={(event) => setLevel(event.target.value as QuizLevel)}>
        {levels.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <TextArea label="Question" hint="Pour ajouter du code, place-le entre deux lignes ```." value={statement} error={fields.statement} onChange={(event) => setStatement(event.target.value)} />
      <p className="text-soft">Coche chaque choix juste. S’il y en a plusieurs, il faudra tous les trouver.</p>
      <ol className="divide-y divide-line">
        {choices.map(({ key, text, correct, explanation }, index) => (
          <li key={key} className="space-y-3 py-4">
            <TextField label={`Choix ${index + 1}`} value={text} onChange={(event) => change(key, { text: event.target.value })} />
            <TextField
              label={`Explication du choix ${index + 1} (facultative)`}
              value={explanation}
              onChange={(event) => change(key, { explanation: event.target.value })}
            />
            <div className="flex items-center justify-between">
              <label className="flex min-h-10 items-center gap-3">
                <input type="checkbox" checked={correct} onChange={(event) => change(key, { correct: event.target.checked })} className="size-5 accent-primary" />
                Choix {index + 1} juste
              </label>
              {choices.length > MIN && (
                <Button variant="quiet" aria-label={`Retirer le choix ${index + 1}`} onClick={() => setChoices(choices.filter((c) => c.key !== key))}>
                  <X size={18} aria-hidden />
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
      {choices.length < MAX && (
        <Button onClick={() => setChoices([...choices, { key: Math.max(...choices.map((c) => c.key)) + 1, ...empty }])}>
          <Plus size={18} aria-hidden /> Ajouter un choix
        </Button>
      )}
    </FormDialog>
  )
}
