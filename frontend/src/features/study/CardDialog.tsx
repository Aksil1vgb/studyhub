import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { TextArea } from '../../components/Field'
import { ApiError } from '../../lib/api'
import type { Flashcard } from '../../lib/types'
import { useSaveCard } from './study'

interface Props {
  courseId: string
  card: Flashcard | null
  onClose: () => void
  onSaved?: (card: Flashcard) => void
}

export function CardDialog({ courseId, card, onClose, onSaved }: Props) {
  const [question, setQuestion] = useState(card?.question ?? '')
  const [answer, setAnswer] = useState(card?.answer ?? '')
  const [explanation, setExplanation] = useState(card?.explanation ?? '')
  const save = useSaveCard(courseId, card?.id)
  const fields = save.error instanceof ApiError ? save.error.fields : {}
  return (
    <FormDialog
      title={card ? 'Modifier la carte' : 'Nouvelle carte'}
      submitLabel="Enregistrer"
      pending={save.isPending}
      error={Object.keys(fields).length ? null : save.error}
      onClose={onClose}
      onSubmit={() =>
        save.mutate(
          { question, answer, explanation },
          {
            onSuccess: (saved) => {
              onSaved?.(saved)
              onClose()
            },
          },
        )
      }
    >
      <TextArea
        label="Question"
        value={question}
        hint="Une seule chose à la fois : une carte courte se retient mieux."
        error={fields.question}
        onChange={(event) => setQuestion(event.target.value)}
      />
      <TextArea label="Réponse" value={answer} error={fields.answer} onChange={(event) => setAnswer(event.target.value)} />
      <TextArea
        label="Explication (facultative)"
        value={explanation}
        error={fields.explanation}
        onChange={(event) => setExplanation(event.target.value)}
      />
    </FormDialog>
  )
}
