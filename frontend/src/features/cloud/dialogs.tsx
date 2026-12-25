import { useState } from 'react'
import { Button } from '../../components/Button'
import { Dialog, FormDialog } from '../../components/Dialog'
import { SelectField, TextField } from '../../components/Field'
import { ApiError, errorMessage } from '../../lib/api'
import type { CloudProvider } from '../../lib/types'
import { useCourses } from '../courses/courses'
import { useSubjects } from '../subjects/subjects'
import { readAmount, useAddProvider, useAllowCourses, useAvailableModels, useSaveCloudModel, useUpdateProvider } from './cloud'
import { CHECKED_ON, presets } from './presets'

const link = 'text-primary underline underline-offset-4'
const fieldsOf = (error: unknown) => (error instanceof ApiError ? error.fields : {})

export function AddProviderDialog({ onClose }: { onClose: () => void }) {
  const [choice, setChoice] = useState(presets[0]?.name ?? '')
  const preset = presets.find((p) => p.name === choice)
  const [custom, setCustom] = useState({ name: '', baseUrl: '' })
  const [apiKey, setApiKey] = useState('')
  const add = useAddProvider()
  const fields = fieldsOf(add.error)
  return (
    <FormDialog
      title="Ajouter un fournisseur"
      submitLabel="Ajouter"
      pending={add.isPending}
      error={add.error}
      onClose={onClose}
      onSubmit={() =>
        add.mutate(
          { name: preset?.name ?? custom.name, baseUrl: preset?.baseUrl ?? custom.baseUrl, apiKey, models: preset?.models ?? [] },
          { onSuccess: onClose },
        )
      }
    >
      <SelectField label="Fournisseur" value={choice} onChange={(event) => setChoice(event.target.value)}>
        {presets.map((p) => (
          <option key={p.name}>{p.name}</option>
        ))}
        <option value="">Un autre</option>
      </SelectField>
      {preset ? (
        <div className="space-y-2">
          <p>
            Tes textes : {preset.data.charAt(0).toLowerCase() + preset.data.slice(1)} Siège de la société : {preset.country}.
          </p>
          <p>
            <a href={preset.keyUrl} target="_blank" rel="noreferrer" className={link}>
              Créer une clé chez {preset.name}
            </a>
          </p>
          <p className="text-sm text-soft">
            Modèles ajoutés : {preset.models.map((m) => m.name).join(' et ')}, avec leurs prix du {CHECKED_ON}.
          </p>
        </div>
      ) : (
        <>
          <TextField label="Nom" maxLength={100} value={custom.name} error={fields.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
          <TextField
            label="Adresse de l’API"
            type="url"
            placeholder="https://…/v1"
            hint="Le fournisseur doit accepter l’API « chat completions » d’OpenAI."
            value={custom.baseUrl}
            error={fields.baseUrl}
            onChange={(e) => setCustom({ ...custom, baseUrl: e.target.value })}
          />
        </>
      )}
      <TextField
        label="Clé d’API"
        type="password"
        autoComplete="off"
        hint="Chiffrée sur ton ordinateur, jamais affichée ni mise dans une sauvegarde."
        value={apiKey}
        error={fields.apiKey}
        onChange={(event) => setApiKey(event.target.value)}
      />
    </FormDialog>
  )
}

interface ProviderProps {
  provider: CloudProvider
  onClose: () => void
}

export function EditProviderDialog({ provider, onClose }: ProviderProps) {
  const [input, setInput] = useState({ name: provider.name, apiKey: '' })
  const update = useUpdateProvider(provider.id)
  const fields = fieldsOf(update.error)
  return (
    <FormDialog
      title={`Modifier ${provider.name}`}
      submitLabel="Enregistrer"
      pending={update.isPending}
      error={update.error}
      onClose={onClose}
      onSubmit={() => update.mutate(input, { onSuccess: onClose })}
    >
      <TextField label="Nom" maxLength={100} value={input.name} error={fields.name} onChange={(e) => setInput({ ...input, name: e.target.value })} />
      <TextField
        label="Nouvelle clé d’API"
        type="password"
        autoComplete="off"
        hint="Laisse vide pour garder la clé actuelle."
        value={input.apiKey}
        error={fields.apiKey}
        onChange={(e) => setInput({ ...input, apiKey: e.target.value })}
      />
      <p className="text-sm text-soft">L’adresse ne se modifie pas, car tes autorisations valent pour elle. Pour en changer, ajoute un autre fournisseur.</p>
    </FormDialog>
  )
}

export function ModelDialog({ provider, onClose }: ProviderProps) {
  const [input, setInput] = useState({ name: '', inputPrice: '', outputPrice: '' })
  const [checked, setChecked] = useState(false)
  const available = useAvailableModels(provider.id)
  const save = useSaveCloudModel(provider.id)
  const fields = fieldsOf(save.error)
  const prices = { inputPrice: readAmount(input.inputPrice), outputPrice: readAmount(input.outputPrice) }
  const priceError = (value: number | null) => (checked && value === null ? 'Écris un nombre, ou 0 si c’est gratuit.' : undefined)

  function submit() {
    setChecked(true)
    const { inputPrice, outputPrice } = prices
    if (inputPrice !== null && outputPrice !== null) save.mutate({ name: input.name, inputPrice, outputPrice }, { onSuccess: onClose })
  }

  return (
    <FormDialog title={`Ajouter un modèle de ${provider.name}`} submitLabel="Ajouter" pending={save.isPending} error={save.error} onClose={onClose} onSubmit={submit}>
      <TextField
        label="Nom du modèle"
        list="modeles-disponibles"
        autoComplete="off"
        maxLength={200}
        value={input.name}
        error={fields.name}
        hint={
          available.isPending
            ? 'Lecture de la liste du fournisseur…'
            : available.isError
              ? errorMessage(available.error)
              : `${provider.name} propose ${available.data.length} modèles : commence à écrire pour chercher.`
        }
        onChange={(e) => setInput({ ...input, name: e.target.value })}
      />
      <datalist id="modeles-disponibles">
        {available.data?.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <TextField
        label="Prix des jetons lus, en dollars par million"
        inputMode="decimal"
        value={input.inputPrice}
        error={priceError(prices.inputPrice)}
        onChange={(e) => setInput({ ...input, inputPrice: e.target.value })}
      />
      <TextField
        label="Prix des jetons rédigés, en dollars par million"
        inputMode="decimal"
        value={input.outputPrice}
        error={priceError(prices.outputPrice)}
        hint="Ces prix sont sur le site du fournisseur. Ils servent à calculer ta dépense et à respecter ton plafond."
        onChange={(e) => setInput({ ...input, outputPrice: e.target.value })}
      />
    </FormDialog>
  )
}

/** Ce que couvre une autorisation. Le même texte partout où on la donne. */
export function WhatIsSent({ provider }: { provider: string }) {
  return (
    <p>
      Pour répondre, StudyHub enverra à {provider} ta question, le titre et la description du cours, les passages utiles de ses documents et la partie de
      la conversation qui porte dessus. Le fichier entier ne part jamais.
    </p>
  )
}

export function CoursesDialog({ provider, onClose }: ProviderProps) {
  const subjects = useSubjects()
  const courses = useCourses()
  const allow = useAllowCourses(provider.id)
  const allowed = new Set(provider.courseIds)
  // La case suit le clic tout de suite, sans attendre l'enregistrement.
  if (allow.isPending) for (const id of allow.variables.courseIds) allowed[allow.variables.allowed ? 'add' : 'delete'](id)
  const groups = (subjects.data ?? [])
    .map((subject) => ({ subject, list: (courses.data ?? []).filter((course) => course.subjectId === subject.id) }))
    .filter((group) => group.list.length > 0)
  const error = subjects.error ?? courses.error ?? allow.error
  return (
    <Dialog title={`Cours autorisés pour ${provider.name}`} onClose={onClose}>
      <div className="space-y-5">
        <WhatIsSent provider={provider.name} />
        {courses.data && groups.length === 0 && <p className="text-soft">Tu n’as pas encore de cours.</p>}
        {groups.map(({ subject, list }) => {
          const all = list.every((course) => allowed.has(course.id))
          return (
            <fieldset key={subject.id}>
              <legend className="font-semibold">{subject.name}</legend>
              {list.map((course) => (
                <label key={course.id} className="flex min-h-10 items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    checked={allowed.has(course.id)}
                    disabled={allow.isPending}
                    onChange={(event) => allow.mutate({ courseIds: [course.id], allowed: event.target.checked })}
                  />
                  {course.title}
                </label>
              ))}
              {list.length > 1 && (
                <Button
                  variant="quiet"
                  className="-ml-3.5"
                  disabled={allow.isPending}
                  aria-label={`${all ? 'Tout retirer' : 'Tout autoriser'} dans ${subject.name}`}
                  onClick={() => allow.mutate({ courseIds: list.map((course) => course.id), allowed: !all })}
                >
                  {all ? 'Tout retirer' : 'Tout autoriser'}
                </Button>
              )}
            </fieldset>
          )
        })}
        {error && (
          <p role="alert" className="text-danger">
            {errorMessage(error)}
          </p>
        )}
        <div className="flex justify-end">
          <Button onClick={onClose}>Fermer</Button>
        </div>
      </div>
    </Dialog>
  )
}
