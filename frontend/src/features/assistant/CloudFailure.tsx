import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { useAllowCourses } from '../cloud/cloud'
import { WhatIsSent } from '../cloud/dialogs'
import type { AnswerProblem } from './conversations'

interface Props {
  problem: AnswerProblem
  /** Les cours viennent d'être autorisés. */
  onAllowed: () => void
  /** Répondre avec le modèle local, ou nul si ce n'est pas possible. */
  onLocal: (() => void) | null
}

/** Pourquoi il n'y a pas de réponse, et ce qu'on peut faire. Rien n'est renvoyé sans un clic. */
export function CloudFailure({ problem, onAllowed, onLocal }: Props) {
  const [asking, setAsking] = useState(false)
  const allow = useAllowCourses(problem.providerId ?? '')
  const { courses = [], provider = '' } = problem
  // Avec un cours supprimé, autoriser les autres ne suffirait pas.
  const canAllow = problem.code === 'CLOUD_NOT_ALLOWED' && courses.length > 0 && !problem.message.includes('cours supprimé')
  return (
    <div className="mt-6 max-w-prose space-y-3">
      <p role="alert" className={problem.code === 'CLOUD_NOT_ALLOWED' ? '' : 'text-danger'}>
        {problem.message}
      </p>
      {(canAllow || onLocal) && (
        <div className="flex flex-wrap gap-2">
          {canAllow && <Button onClick={() => setAsking(true)}>Autoriser pour {provider}…</Button>}
          {onLocal && <Button onClick={onLocal}>Répondre sur mon ordinateur</Button>}
        </div>
      )}
      {asking && (
        <FormDialog
          title={`Autoriser l’envoi à ${provider} ?`}
          submitLabel="Autoriser et envoyer"
          pending={allow.isPending}
          error={allow.error}
          onClose={() => setAsking(false)}
          onSubmit={() =>
            allow.mutate(
              { courseIds: courses.map((course) => course.id), allowed: true },
              {
                onSuccess: () => {
                  setAsking(false)
                  onAllowed()
                },
              },
            )
          }
        >
          <ul className="list-disc space-y-1 pl-5 font-medium">
            {courses.map((course) => (
              <li key={course.id}>{course.title}</li>
            ))}
          </ul>
          <WhatIsSent provider={provider} />
          <p>
            L’accord vaut aussi pour tes prochaines questions sur {courses.length === 1 ? 'ce cours' : 'ces cours'}. Tu peux le retirer dans{' '}
            <Link to="/parametres/ia-en-ligne" className="text-primary underline underline-offset-4">
              Paramètres, IA en ligne
            </Link>
            .
          </p>
        </FormDialog>
      )}
    </div>
  )
}
