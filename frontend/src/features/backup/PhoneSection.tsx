import { Smartphone } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '../../components/Button'
import { LoadError } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { count, dateTime, duration } from '../../lib/format'
import type { PhoneProgress } from '../../lib/types'
import { useAddPhoneProgress, usePhoneCode, usePhones, useRemovePhone } from './backup'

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

/** Quatre groupes de quatre, plus faciles à recopier. */
const grouped = (code: string) => code.match(/.{1,4}/g)?.join(' ') ?? code

/** Synchronisation automatique, quand l'ordinateur est connecté au téléphone. */
function Sharing() {
  const phones = usePhones()
  const code = usePhoneCode()
  const remove = useRemovePhone()
  if (!phones.data) return phones.isError ? <LoadError error={phones.error} retry={() => void phones.refetch()} /> : null
  const { networks, code: shown } = phones.data
  const error = code.error ?? remove.error
  return (
    <>
      <p>
        Quand cet ordinateur est connecté au partage de connexion de ton téléphone et que l’application y est ouverte, tes cours et ta progression
        se synchronisent tout seuls. Sur les autres réseaux, rien ne se passe.
      </p>
      {phones.data.phones.length > 0 && (
        <ul className="space-y-2">
          {phones.data.phones.map((phone) => (
            <li key={phone.device} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel px-4 py-3">
              <span className="min-w-0">
                <span className="block font-medium">{phone.name}</span>
                <span className="block text-sm text-soft">
                  Partage « {phone.network} ». {phone.lastSyncAt ? `Dernière synchronisation : ${dateTime(phone.lastSyncAt)}.` : 'Pas encore synchronisé.'}
                </span>
              </span>
              <Button disabled={remove.isPending} onClick={() => remove.mutate(phone.device)} aria-label={`Dissocier ${phone.name}`}>
                Dissocier
              </Button>
            </li>
          ))}
        </ul>
      )}
      {shown ? (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Sur le téléphone, active le partage de connexion, puis connecte cet ordinateur dessus.</li>
            <li>Dans l’application, ouvre Réglages et tape ce code.</li>
          </ol>
          <p className="font-mono text-2xl font-semibold tracking-wider">{grouped(shown.value)}</p>
          <p className="text-soft">
            {networks?.length ? `Réseau actuel : ${networks.join(', ')}. ` : networks ? 'Cet ordinateur n’est connecté à aucun réseau. ' : ''}
            Code valable jusqu’à {new Date(shown.expiresAt).toLocaleTimeString('fr-FR', { timeStyle: 'short' })}.
          </p>
          <Button onClick={() => code.mutate(false)}>Annuler</Button>
        </div>
      ) : (
        networks && (
          <Button variant="primary" disabled={code.isPending} onClick={() => code.mutate(true)}>
            <Smartphone size={18} aria-hidden /> Associer un téléphone
          </Button>
        )
      )}
      {!networks && <p>Pour associer un téléphone, ferme StudyHub puis relance-le avec son icône : c’est elle qui repère le partage de connexion.</p>}
      {error && (
        <p role="alert" className="text-danger">
          {errorMessage(error)}
        </p>
      )}
    </>
  )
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
      <Sharing />
      <h3 className="pt-2 text-lg font-semibold">Avec un fichier</h3>
      <p>
        Dans l’application Android, ouvre Réglages, choisis « Enregistrer ma progression », copie le fichier ici, puis ajoute-le. Ce que tu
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
