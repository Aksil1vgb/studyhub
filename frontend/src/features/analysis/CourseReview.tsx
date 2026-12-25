import { useState } from 'react'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { count } from '../../lib/format'
import type { Analysis } from '../../lib/types'
import { useValidateCourse } from './analysis'

/** Rappel des documents d'un cours qui attendent une relecture, avec une validation groupée. */
export function CourseReview({ courseId, analyses }: { courseId: string; analyses: Analysis[] }) {
  const [asking, setAsking] = useState(false)
  const validate = useValidateCourse(courseId)
  const waiting = analyses.filter((a) => a.state === 'TO_REVIEW')
  if (waiting.length === 0) return null
  const scanned = waiting.filter((a) => a.ocrPages > 0).length
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel px-4 py-3">
      <p className="max-w-prose">
        {count(waiting.length, 'document attend', 'documents attendent')} ta relecture. L’assistant n’utilise que les documents validés.
      </p>
      <Button onClick={() => setAsking(true)}>Tout valider</Button>
      {asking && (
        <FormDialog
          title={`Valider ${count(waiting.length, 'document')} sans relire ?`}
          submitLabel="Valider"
          pending={validate.isPending}
          error={validate.error}
          onClose={() => setAsking(false)}
          onSubmit={() => validate.mutate(undefined, { onSuccess: () => setAsking(false) })}
        >
          <p>Le texte lu automatiquement servira tel quel. Tu pourras toujours le corriger ensuite.</p>
          {scanned > 0 && (
            <p>
              {count(scanned, 'document contient', 'documents contiennent')} des pages scannées, où les erreurs sont plus fréquentes : relis-les de préférence.
            </p>
          )}
        </FormDialog>
      )}
    </div>
  )
}
