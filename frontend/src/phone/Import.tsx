import { FolderDown, FolderUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../components/Button'
import { Page } from '../components/Page'
import { useBackupStatus } from '../features/backup/backup'
import { dateTime, localDay } from '../lib/format'
import { ComputerSection } from './ComputerSection'
import { bridge, onCourses, onExport, onImport, type ImportState } from './bridge'

/** Choix de la sauvegarde, puis avancement de la copie. À la fin, l'application recharge la page. */
function ImportButton({ label }: { label: string }) {
  const [{ percent, error }, setState] = useState<ImportState>({ percent: null, error: null })
  useEffect(() => onImport(setState), [])
  return (
    <div className="space-y-3">
      <Button variant="primary" disabled={percent !== null} onClick={() => bridge().choose()}>
        <FolderDown size={18} aria-hidden /> {label}
      </Button>
      <div role="status">
        {percent !== null && (
          <>
            <p className="mb-1.5">Copie en cours, {percent} %. Garde l’application ouverte.</p>
            <progress aria-label="Avancement de la copie" value={percent} max={100} className="w-full accent-primary" />
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

const steps = [
  'Sur ton ordinateur, ouvre StudyHub, puis Paramètres, et choisis « Télécharger une sauvegarde ».',
  'Copie ce fichier ZIP sur ton téléphone, par exemple avec un câble USB.',
  'Reviens ici et choisis ce fichier.',
]

/** Premier lancement, avant toute copie. */
export function Welcome() {
  useEffect(() => onCourses(() => window.location.reload()), [])
  return (
    <main>
      <Page title="Tes cours sur ton téléphone">
        <div className="max-w-xl space-y-6">
          <p>Une fois copiés ici, tes cours, tes notes, tes cartes et tes QCM marchent sans réseau et même quand ton ordinateur est éteint.</p>
          <ComputerSection />
          <h2 className="text-xl font-semibold">Ou avec un fichier</h2>
          <ol className="list-decimal space-y-2 pl-6">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <ImportButton label="Choisir la sauvegarde" />
        </div>
      </Page>
    </main>
  )
}

function UpdateSection() {
  const copiedAt = useBackupStatus().data?.lastBackupAt
  return (
    <section aria-labelledby="copie" className="space-y-4">
      <h2 id="copie" className="text-xl font-semibold">
        Sans partage de connexion : copier un fichier
      </h2>
      {copiedAt && <p className="text-soft">Sauvegarde du {dateTime(copiedAt)}.</p>}
      <p>
        Pour retrouver ici ce que tu as ajouté depuis, par exemple de nouveaux QCM, fais une nouvelle sauvegarde sur l’ordinateur et choisis-la.
        Tes réponses, tes révisions et tes notes du téléphone sont gardées.
      </p>
      <ImportButton label="Mettre à jour mes cours" />
    </section>
  )
}

/** Le travail du téléphone, à rapporter sur l'ordinateur. */
function ProgressSection() {
  const [result, setResult] = useState<{ error: string | null } | null>(null)
  useEffect(() => onExport((error) => setResult({ error })), [])
  return (
    <section aria-labelledby="progression" className="space-y-4">
      <h2 id="progression" className="text-xl font-semibold">
        Ma progression vers l’ordinateur
      </h2>
      <p>
        Enregistre un fichier avec tes révisions, tes réponses, tes notes et ton temps d’étude. Copie-le sur l’ordinateur, puis dans StudyHub
        ouvre Paramètres et choisis « Ajouter la progression du téléphone ». Ce que tu as fait là-bas est gardé aussi.
      </p>
      <Button
        onClick={() => {
          setResult(null)
          bridge().export(`studyhub-telephone-${localDay(new Date())}.json`)
        }}
      >
        <FolderUp size={18} aria-hidden /> Enregistrer ma progression
      </Button>
      <p role="status">{result?.error === null && 'Progression enregistrée. Il reste à copier ce fichier sur l’ordinateur.'}</p>
      {result?.error && (
        <p role="alert" className="text-danger">
          {result.error}
        </p>
      )}
      <p className="text-soft">Désinstaller l’application efface ce qui n’a pas été rapporté.</p>
    </section>
  )
}

/** Dans les paramètres. */
export function PhoneSettings() {
  return (
    <>
      <ComputerSection />
      <UpdateSection />
      <ProgressSection />
    </>
  )
}
