import { useState } from 'react'
import { Button } from '../../components/Button'
import { Dialog, FormDialog } from '../../components/Dialog'
import { LoadError, Loading } from '../../components/Page'
import { count } from '../../lib/format'
import type { QuizCandidate } from '../../lib/types'
import { useCandidates, usePrepare } from './preparation'

const TITLE = 'Préparer les QCM'

/** Choix des cours d'une matière à préparer à la suite. */
export function PreparationDialog({ subjectId, onClose }: { subjectId: string; onClose: () => void }) {
  const candidates = useCandidates(subjectId)
  if (candidates.isError || !candidates.data) {
    return (
      <Dialog title={TITLE} onClose={onClose}>
        {candidates.isError ? <LoadError error={candidates.error} retry={() => void candidates.refetch()} /> : <Loading />}
      </Dialog>
    )
  }
  if (candidates.data.every((c) => c.pages === 0)) {
    return (
      <Dialog title={TITLE} onClose={onClose}>
        <p>StudyHub lit seulement les documents que tu as validés, et cette matière n’en a aucun. Importe un document dans un cours, puis relis-le.</p>
        <div className="mt-6 flex justify-end">
          <Button onClick={onClose}>Fermer</Button>
        </div>
      </Dialog>
    )
  }
  return <Choice candidates={candidates.data} onClose={onClose} />
}

function Choice({ candidates, onClose }: { candidates: QuizCandidate[]; onClose: () => void }) {
  const prepare = usePrepare()
  const readable = candidates.filter((c) => c.pages > 0)
  // Au départ, les cours qui n'ont pas encore de questions.
  const [chosen, setChosen] = useState(() => readable.filter((c) => c.questions === 0).map((c) => c.courseId))
  const all = chosen.length === readable.length
  const pages = readable.filter((c) => chosen.includes(c.courseId)).reduce((sum, c) => sum + c.pages, 0)
  return (
    <FormDialog
      title={TITLE}
      submitLabel={chosen.length ? `Préparer ${count(chosen.length, 'cours', 'cours')}` : 'Préparer'}
      pending={prepare.isPending || chosen.length === 0}
      error={prepare.error}
      onClose={onClose}
      // Dans l'ordre de la matière, pas dans celui des clics.
      onSubmit={() => prepare.mutate(readable.map((c) => c.courseId).filter((id) => chosen.includes(id)), { onSuccess: onClose })}
    >
      <p>L’IA locale écrit et vérifie les questions de chaque cours, l’un après l’autre. Tes questions actuelles ne changent pas.</p>
      <fieldset className="space-y-1">
        <legend className="mb-1 font-medium">Cours à préparer</legend>
        <Button variant="quiet" className="-ml-3.5" onClick={() => setChosen(all ? [] : readable.map((c) => c.courseId))}>
          {all ? 'Tout décocher' : 'Tout cocher'}
        </Button>
        {candidates.map(({ courseId, title, pages, questions }) => (
          <label key={courseId} className={`flex min-h-10 items-center gap-3 ${pages ? '' : 'text-soft'}`}>
            <input
              type="checkbox"
              disabled={pages === 0}
              checked={chosen.includes(courseId)}
              onChange={(event) => setChosen(event.target.checked ? [...chosen, courseId] : chosen.filter((c) => c !== courseId))}
              className="size-5 shrink-0 accent-primary"
            />
            <span className="min-w-0 wrap-anywhere">
              {title}
              <span className="text-soft">
                , {pages ? count(pages, 'page') : 'aucun document validé'}
                {questions > 0 && `, déjà ${count(questions, 'question')}`}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-sm text-soft">
        {pages > 0 && `${count(pages, 'page')} à lire. `}Compte plusieurs minutes par cours. Laisse l’ordinateur allumé, branché et sans mise en veille. Tu peux fermer cette fenêtre : la préparation continue.
      </p>
    </FormDialog>
  )
}
