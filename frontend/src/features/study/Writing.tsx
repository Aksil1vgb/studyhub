import { Sparkles } from 'lucide-react'
import { Button } from '../../components/Button'
import { errorMessage } from '../../lib/api'
import { count } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { BackgroundJob } from '../../lib/types'
import { DocumentsDialog } from './DocumentsDialog'
import { useStopWriting, useWrite, type Material } from './study'

const texts = {
  summary: {
    title: 'Rédiger la synthèse',
    note: 'Les définitions, théorèmes, méthodes et exemples que tu as validés sont recopiés. L’IA locale ajoute le reste, avec le passage qui le justifie.',
    again:
      'Les points que tu as écrits ou modifiés restent. Tous les autres sont remplacés, et un point que tu as supprimé peut revenir.',
    found: ['point trouvé', 'points trouvés'],
  },
  flashcards: {
    title: 'Proposer des cartes',
    note: 'L’IA locale propose des questions, avec le passage du cours qui contient la réponse. Tu choisis ensuite celles que tu gardes.',
    again: 'Tes cartes actuelles ne changent pas, et une carte écartée n’est pas proposée à nouveau.',
    found: ['carte proposée', 'cartes proposées'],
  },
  quiz: {
    title: 'Préparer des questions',
    note: 'L’IA locale écrit des questions avec le passage qui permet d’y répondre, puis y répond sans voir son corrigé. Celles où elle se contredit sont refusées.',
    again: 'Tes questions actuelles ne changent pas, et une question écartée n’est pas proposée à nouveau.',
    found: ['question vérifiée', 'questions vérifiées'],
  },
  exercises: {
    title: 'Inventer des exercices',
    note: 'L’IA locale écrit de nouveaux exercices, puis résout chacun deux fois. Elle garde seulement ceux où elle trouve deux fois la même réponse. Dans nos essais, la plupart contenaient quand même une erreur : vérifie-les avec ton cours. Compte quelques minutes par exercice.',
    again: 'Tes exercices actuels ne changent pas.',
    found: ['exercice à vérifier', 'exercices à vérifier'],
  },
  visuals: {
    title: 'Chercher ce qui se visualise',
    note: 'L’IA locale cherche dans ton cours les notions qui se comprennent mieux en image, et prépare leurs données de départ. Les dessins et les calculs sont faits par StudyHub.',
    again: 'Tes visuels actuels ne changent pas, et un visuel écarté n’est pas proposé à nouveau.',
    found: ['visuel proposé', 'visuels proposés'],
  },
} as const

interface DialogProps {
  courseId: string
  material: Material
  /** Il y a déjà du contenu. */
  again: boolean
  onClose: () => void
}

/** Choix des documents à lire, puis lancement. */
export function WritingDialog({ courseId, material, again, onClose }: DialogProps) {
  const write = useWrite(courseId, material)
  const text = texts[material]
  return (
    <DocumentsDialog
      courseId={courseId}
      title={text.title}
      roles={['COURS']}
      pending={write.isPending}
      error={write.error}
      onClose={onClose}
      onSubmit={(documentIds) => write.mutate(documentIds, { onSuccess: onClose })}
      before={<p>{text.note}</p>}
      after={
        <>
          {again && <p>{text.again}</p>}
          <p className="text-sm text-soft">Compte plusieurs minutes pour un long cours. Tu peux continuer à utiliser StudyHub. Rien ne quitte ton ordinateur.</p>
        </>
      }
    />
  )
}

/** Avancement, puis bilan de la dernière lecture. */
export function WritingProgress({ courseId, material, job }: { courseId: string; material: Material; job: BackgroundJob | null }) {
  const stop = useStopWriting(courseId, material)
  if (!job) return null
  const [one, several] = texts[material].found
  const found = count(job.found, one, several)
  if (job.running) {
    return (
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel p-4">
        <p role="status">
          {job.done < job.total ? `Le modèle lit le cours : ${job.done} sur ${job.total}.` : 'Le modèle termine.'} {found}.
        </p>
        <Button disabled={stop.isPending} onClick={() => stop.mutate(undefined)}>
          Arrêter
        </Button>
        {stop.isError && (
          <p role="alert" className="text-danger">
            {errorMessage(stop.error)}
          </p>
        )}
      </div>
    )
  }
  if (job.error) {
    return (
      <p role="alert" className="mb-6 text-danger">
        {job.error}
      </p>
    )
  }
  return (
    <p role="status" className="mb-6 text-soft">
      {job.done < job.total ? `Lecture arrêtée à ${job.done} sur ${job.total}` : 'Lecture terminée'} : {found}.
      {job.skipped > 0 && ` ${count(job.skipped, 'page n’a pas pu être lue', 'pages n’ont pas pu être lues')}.`}
    </p>
  )
}

export function WriteButton({ label, primary, disabled, onClick }: { label: string; primary: boolean; disabled: boolean; onClick: () => void }) {
  if (phone) return null
  return (
    <Button variant={primary ? 'primary' : 'secondary'} disabled={disabled} onClick={onClick}>
      <Sparkles size={18} aria-hidden /> {label}
    </Button>
  )
}
