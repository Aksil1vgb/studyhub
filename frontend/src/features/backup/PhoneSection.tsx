import { Smartphone } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '../../components/Button'
import { errorMessage } from '../../lib/api'
import { count, duration } from '../../lib/format'
import type { PhoneProgress } from '../../lib/types'
import { useAddPhoneProgress } from './backup'

function added(p: PhoneProgress): string {
  const list = [
    p.reviews && count(p.reviews, 'révision'),
    p.quizzes && count(p.quizzes, 'série de QCM', 'séries de QCM'),
    p.exercises && count(p.exercises, 'exercice'),
    p.exams && count(p.exams, 'examen'),
    p.notes && count(p.notes, 'note'),
    p.seconds >= 60 && `${duration(p.seconds)} d’étude`,
  ].filter(Boolean)
  if (p.known) return 'Cette progression a déjà été ajoutée. Rien n’a changé.'
  return list.length ? `Ajouté depuis le téléphone : ${list.join(', ')}.` : 'Progression ajoutée.'
}

/** Ramène ici le travail fait avec l'application Android. */
export function PhoneSection() {
  const add = useAddPhoneProgress()
  const input = useRef<HTMLInputElement>(null)
  return (
    <section aria-labelledby="telephone" className="space-y-4">
      <h2 id="telephone" className="text-xl font-semibold">
        Téléphone
      </h2>
      <p>
        Dans l’application Android, ouvre Paramètres, choisis « Enregistrer ma progression », copie le fichier ici, puis ajoute-le. Ce que tu
        as fait sur cet ordinateur est gardé.
      </p>
      <Button disabled={add.isPending} onClick={() => input.current?.click()}>
        <Smartphone size={18} aria-hidden /> Ajouter la progression du téléphone
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json"
        hidden
        aria-label="Progression du téléphone"
        onChange={(event) => {
          const chosen = event.target.files?.[0]
          event.target.value = ''
          if (chosen) add.mutate(chosen)
        }}
      />
      <div role="status">
        {add.isPending && <p>Ajout en cours…</p>}
        {add.data && (
          <>
            <p>{added(add.data)}</p>
            {add.data.missing > 0 && (
              <p>{count(add.data.missing, 'élément laissé', 'éléments laissés')} de côté : le cours, la carte ou l’exercice a été supprimé ici.</p>
            )}
            {!add.data.known && <p>Pour les mêmes données des deux côtés, fais maintenant une sauvegarde et choisis-la sur le téléphone.</p>}
          </>
        )}
      </div>
      {add.isError && (
        <p role="alert" className="text-danger">
          {errorMessage(add.error)}
        </p>
      )}
    </section>
  )
}
