import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { SelectField, TextField } from '../../components/Field'
import { LoadError, Loading, Page } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { dateTime } from '../../lib/format'
import type { Cloud, CloudMode } from '../../lib/types'
import { dollars, readAmount, useCloud, useCloudCalls, useSaveCloudSettings } from './cloud'
import { AddProviderDialog } from './dialogs'
import { CHECKED_ON, costOf100, presets } from './presets'
import { ProviderCard } from './ProviderCard'

export function CloudPage() {
  const cloud = useCloud()
  const [adding, setAdding] = useState(false)
  if (cloud.isPending) return <Loading />
  if (cloud.isError) return <LoadError error={cloud.error} retry={() => void cloud.refetch()} />
  const { providers } = cloud.data
  const hasModel = providers.some((p) => p.models.length > 0)
  return (
    <Page
      title="IA en ligne"
      above={
        <p className="mb-3 text-soft">
          <Link to="/parametres" className="underline-offset-4 hover:underline">
            Paramètres
          </Link>
        </p>
      }
    >
      <div className="space-y-12">
        <div className="max-w-prose space-y-3">
          <p>
            Facultatif : StudyHub fonctionne entièrement sans. Un modèle en ligne sert surtout aux démonstrations et aux corrections difficiles. Son
            usage est facturé par le fournisseur que tu choisis.
          </p>
          <p>Aucun cours ne part sans ton accord, donné cours par cours et fournisseur par fournisseur. Tu peux le retirer à tout moment.</p>
        </div>
        <section aria-labelledby="fournisseurs" className="space-y-4">
          <h2 id="fournisseurs" className="text-xl font-semibold">
            Fournisseurs
          </h2>
          {providers.length === 0 && <p>Aucun fournisseur : rien ne peut partir en ligne.</p>}
          {providers.map((provider) => (
            <ProviderCard key={provider.id} provider={provider} />
          ))}
          <Button variant={providers.length === 0 ? 'primary' : 'secondary'} onClick={() => setAdding(true)}>
            <Plus size={18} aria-hidden /> Ajouter un fournisseur
          </Button>
        </section>
        {/* Recréé seulement quand les modèles changent, pour garder la confirmation après l'enregistrement. */}
        {hasModel && <Settings key={providers.flatMap((p) => p.models.map((m) => m.id)).join()} cloud={cloud.data} />}
        {hasModel ? <Calls /> : null}
        <Comparison open={providers.length === 0} />
      </div>
      {adding && <AddProviderDialog onClose={() => setAdding(false)} />}
    </Page>
  )
}

const modes: { value: CloudMode; label: string; help: string }[] = [
  { value: 'LOCAL', label: 'Sur mon ordinateur', help: 'Rien ne part en ligne, même si Ollama est en panne.' },
  {
    value: 'AUTOMATIC',
    label: 'Automatique',
    help: 'En ligne pour une démonstration, une correction, une résolution ou une longue question, si tous ses cours sont autorisés. Sinon, sur ton ordinateur.',
  },
  { value: 'CLOUD', label: 'En ligne', help: 'Toujours le modèle en ligne. Si un cours n’est pas autorisé, StudyHub te demande avant d’envoyer.' },
]

function Settings({ cloud }: { cloud: Cloud }) {
  const [mode, setMode] = useState(cloud.mode)
  const [modelId, setModelId] = useState(cloud.cloudModelId ?? '')
  const [limit, setLimit] = useState(cloud.monthlyLimit.toLocaleString('fr-FR', { useGrouping: false }))
  const save = useSaveCloudSettings()
  const amount = readAmount(limit)
  return (
    <section aria-labelledby="reglages">
      <h2 id="reglages" className="mb-4 text-xl font-semibold">
        Quand l’utiliser
      </h2>
      <form
        noValidate
        className="max-w-prose space-y-6"
        onSubmit={(event) => {
          event.preventDefault()
          if (amount !== null) save.mutate({ mode, cloudModelId: modelId, monthlyLimit: amount })
        }}
      >
        <fieldset className="space-y-3">
          <legend className="mb-2 font-medium">Mode proposé dans l’assistant</legend>
          {modes.map(({ value, label, help }) => (
            <label key={value} className="flex items-start gap-3">
              <input type="radio" name="mode" className="mt-1 size-4 shrink-0 accent-primary" checked={mode === value} onChange={() => setMode(value)} />
              <span>
                <span className="font-medium">{label}</span>
                <span className="block text-sm text-soft">{help}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <SelectField label="Modèle en ligne" value={modelId} onChange={(event) => setModelId(event.target.value)}>
          {cloud.providers.map((provider) => (
            <optgroup key={provider.id} label={provider.name}>
              {provider.models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </optgroup>
          ))}
        </SelectField>
        <TextField
          label="Plafond de dépense par mois, en dollars"
          inputMode="decimal"
          value={limit}
          onChange={(event) => setLimit(event.target.value)}
          error={amount === null ? 'Écris un nombre, par exemple 5.' : undefined}
          hint={`Dépensé ce mois-ci : ${dollars(cloud.spentThisMonth)}, calculé avec les prix que tu as saisis. Une fois le plafond atteint, plus rien ne part. Fixe aussi une limite chez ton fournisseur : c’est lui qui facture.`}
        />
        {save.isError && (
          <p role="alert" className="text-danger">
            {errorMessage(save.error)}
          </p>
        )}
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" disabled={save.isPending}>
            Enregistrer
          </Button>
          <span role="status">{save.isSuccess && 'Réglages enregistrés.'}</span>
        </div>
      </form>
    </section>
  )
}

const outcomes = { COMPLETE: '', STOPPED: ', arrêté', FAILED: ', sans réponse complète' }

function Calls() {
  const calls = useCloudCalls()
  return (
    <section aria-labelledby="envois" className="space-y-4">
      <h2 id="envois" className="text-xl font-semibold">
        Journal des envois
      </h2>
      <p className="max-w-prose">Chaque envoi est inscrit ici avant de partir, sans son texte.</p>
      {calls.isError && <p className="text-danger">{errorMessage(calls.error)}</p>}
      {calls.data?.length === 0 && <p className="text-soft">Rien n’est encore parti en ligne.</p>}
      {calls.data && calls.data.length > 0 && (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tableau des envois">
          <table className="w-full min-w-2xl text-left">
            <thead className="text-soft">
              <tr className="border-b border-line">
                {['Date', 'Modèle', 'Cours concernés', 'Jetons', 'Coût'].map((title) => (
                  <th key={title} scope="col" className="py-2 pr-4 font-medium">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {calls.data.map((call, index) => (
                <tr key={index} className="border-b border-line align-top">
                  <td className="py-3 pr-4 whitespace-nowrap">{dateTime(call.createdAt)}</td>
                  <td className="py-3 pr-4">
                    {call.model}
                    <span className="block text-sm text-soft">
                      {call.provider}
                      {outcomes[call.outcome]}
                    </span>
                  </td>
                  <td className="py-3 pr-4">
                    {call.task === 'BENCHMARK'
                      ? 'Aucun : questions de comparaison'
                      : call.courses.length === 0
                        ? 'Aucun'
                        : call.courses.map((title) => title ?? 'Cours supprimé').join(', ')}
                  </td>
                  <td className="py-3 pr-4">{call.promptTokens === null ? 'Inconnu' : ((call.promptTokens ?? 0) + (call.outputTokens ?? 0)).toLocaleString('fr-FR')}</td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    {dollars(call.cost)}
                    {call.costEstimated && <span className="block text-sm text-soft">estimation</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Comparison({ open }: { open: boolean }) {
  return (
    <details open={open} className="rounded-lg border border-line">
      <summary className="cursor-pointer rounded-lg px-4 py-3 font-medium hover:bg-panel">Comparer quelques fournisseurs</summary>
      <div className="space-y-4 border-t border-line p-4">
        <p className="max-w-prose">
          Relevé le {CHECKED_ON} sur les sites des fournisseurs, à vérifier avant de payer. Le coût suppose 100 questions difficiles : 4 000 jetons
          lus et 1 500 rédigés à chaque fois. Quand un prix change selon l’heure ou la date, le plus élevé est retenu.
        </p>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Comparaison des fournisseurs">
          <table className="w-full min-w-2xl text-left">
            <thead className="text-soft">
              <tr className="border-b border-line">
                {['Fournisseur', 'Modèle', '100 questions', 'Ce que deviennent tes textes'].map((title) => (
                  <th key={title} scope="col" className="py-2 pr-4 font-medium">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            {presets.map((preset) => (
              <tbody key={preset.name}>
                {preset.models.map((model, index) => (
                  <tr key={model.name} className="border-b border-line align-top">
                    {index === 0 && (
                      <th scope="rowgroup" rowSpan={preset.models.length} className="py-2.5 pr-4 font-medium">
                        {preset.name}
                        <span className="block text-sm font-normal text-soft">{preset.country}</span>
                      </th>
                    )}
                    <td className="py-2.5 pr-4">{model.name}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{dollars(costOf100(model))}</td>
                    {index === 0 && (
                      <td rowSpan={preset.models.length} className="max-w-64 py-2.5 pr-4">
                        {preset.data}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </div>
    </details>
  )
}
