import { RefreshCw } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '../components/Button'
import { TextField } from '../components/Field'
import { dateTime } from '../lib/format'
import { bridge, computerState, onComputer } from './bridge'

/** Synchronisation avec l'ordinateur, par le partage de connexion de ce téléphone. */
export function ComputerSection() {
  const [state, setState] = useState(computerState)
  useEffect(() => onComputer(() => setState(computerState())), [])
  const refresh = () => setState(computerState())
  const { paired, syncedAt, sharing, seen, pairing, percent, error } = state
  return (
    <section aria-labelledby="ordinateur" className="space-y-4">
      <h2 id="ordinateur" className="text-xl font-semibold">
        Synchroniser avec l’ordinateur
      </h2>
      <p>
        Active le partage de connexion du téléphone, connecte l’ordinateur dessus, lance StudyHub là-bas et garde cette application ouverte. Tes
        cours arrivent et ta progression part, sans utiliser ton forfait.
      </p>
      {paired || pairing ? (
        <>
          <div role="status" className="space-y-1.5">
            {percent !== null ? (
              <>
                <p>Synchronisation en cours, {percent} %. Garde l’application ouverte.</p>
                <progress aria-label="Avancement de la synchronisation" value={percent} max={100} className="w-full accent-primary" />
              </>
            ) : !sharing ? (
              <>
                <p>Je ne trouve pas de partage de connexion actif sur ce téléphone.</p>
                {seen && (
                  <details className="text-sm text-soft">
                    <summary>Il est pourtant activé ?</summary>
                    <p className="mt-1.5 break-words">Envoie une capture de ce détail : {seen}.</p>
                  </details>
                )}
              </>
            ) : pairing ? (
              <p>J’attends l’ordinateur. Laisse le code affiché là-bas.</p>
            ) : (
              <p>Le partage de connexion est actif.</p>
            )}
            {syncedAt > 0 && <p className="text-soft">Dernière synchronisation : {dateTime(new Date(syncedAt).toISOString())}.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {pairing ? (
              <Button
                onClick={() => {
                  bridge().cancelPairing()
                  refresh()
                }}
              >
                Annuler
              </Button>
            ) : (
              <>
                <Button variant="primary" disabled={!sharing || percent !== null} onClick={() => bridge().sync()}>
                  <RefreshCw size={18} aria-hidden /> Synchroniser maintenant
                </Button>
                <Button
                  onClick={() => {
                    bridge().unpair()
                    refresh()
                  }}
                >
                  Dissocier
                </Button>
              </>
            )}
          </div>
        </>
      ) : (
        <PairForm onPaired={refresh} />
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </section>
  )
}

function PairForm({ onPaired }: { onPaired: () => void }) {
  const [code, setCode] = useState('')
  const [incomplete, setIncomplete] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (bridge().pair(code)) onPaired()
    else setIncomplete(true)
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <TextField
        label="Code affiché par l’ordinateur"
        hint="Sur l’ordinateur : Paramètres, « Associer un téléphone ». À faire une seule fois."
        error={incomplete ? 'Ce code est incomplet : il a 16 lettres et chiffres.' : undefined}
        value={code}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        onChange={(event) => {
          setCode(event.target.value)
          setIncomplete(false)
        }}
      />
      <Button type="submit" variant="primary">
        Associer l’ordinateur
      </Button>
    </form>
  )
}
