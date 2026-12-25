import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { Menu } from '../../components/Menu'
import { errorMessage } from '../../lib/api'
import { count } from '../../lib/format'
import type { CloudProvider } from '../../lib/types'
import { useBenchmark, useStartBenchmark } from '../models/models'
import { host, useDeleteCloudModel, useDeleteProvider } from './cloud'
import { CoursesDialog, EditProviderDialog, ModelDialog } from './dialogs'

export function ProviderCard({ provider }: { provider: CloudProvider }) {
  const [dialog, setDialog] = useState<'edit' | 'delete' | 'model' | 'courses' | null>(null)
  const removeModel = useDeleteCloudModel()
  const remove = useDeleteProvider(provider.id)
  const benchmark = useBenchmark()
  const compare = useStartBenchmark()
  const running = benchmark.data?.running
  const close = () => setDialog(null)
  const error = removeModel.error ?? compare.error
  return (
    <article className="rounded-lg border border-line p-4">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold">{provider.name}</h3>
          <p className="text-sm text-soft">{host(provider.baseUrl)}, clé enregistrée</p>
        </div>
        <Menu
          label={`Actions sur ${provider.name}`}
          items={[
            { label: 'Renommer ou changer la clé', onSelect: () => setDialog('edit') },
            { label: 'Supprimer', danger: true, onSelect: () => setDialog('delete') },
          ]}
        />
      </header>
      <ul className="my-4">
        {provider.models.map((model) => (
          <li key={model.id} className="flex flex-wrap items-center gap-x-4 border-t border-line py-2">
            <span className="min-w-0 grow">
              <span className="font-medium wrap-anywhere">{model.name}</span>
              <span className="block text-sm text-soft">
                {model.inputPrice.toLocaleString('fr-FR')} $ lus, {model.outputPrice.toLocaleString('fr-FR')} $ rédigés, par million de jetons
              </span>
            </span>
            <Button variant="quiet" disabled={removeModel.isPending} onClick={() => removeModel.mutate(model.id)} aria-label={`Retirer ${model.name}`}>
              Retirer
            </Button>
          </li>
        ))}
        {provider.models.length === 0 && <li>Ajoute un modèle pour pouvoir utiliser ce fournisseur.</li>}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setDialog('model')}>Ajouter un modèle</Button>
        <Button onClick={() => setDialog('courses')}>Cours autorisés ({provider.courseIds.length})</Button>
        {provider.models.length > 0 && (
          <Button
            variant="quiet"
            disabled={running != null || compare.isPending}
            onClick={() => compare.mutate({ models: [], cloudModels: provider.models.map((m) => m.id) })}
          >
            Comparer leurs réponses
          </Button>
        )}
      </div>
      {provider.models.length > 0 && (
        <p className="mt-3 text-sm text-soft">La comparaison envoie quelques questions fixes, sans aucun de tes cours. Elle est facturée.</p>
      )}
      <div role="status" className="mt-3 text-sm text-soft">
        {running ? (
          <p>
            {running.model} : question {Math.min(running.done + 1, running.total)} sur {running.total}.
          </p>
        ) : (
          compare.isSuccess && (
            <p>
              {benchmark.data?.error ?? (
                <>
                  Terminé.{' '}
                  <Link to="/parametres/modeles" className="text-primary underline underline-offset-4">
                    Lire les réponses à côté de celles de tes modèles
                  </Link>
                </>
              )}
            </p>
          )
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-danger">
          {errorMessage(error)}
        </p>
      )}
      {dialog === 'edit' && <EditProviderDialog provider={provider} onClose={close} />}
      {dialog === 'model' && <ModelDialog provider={provider} onClose={close} />}
      {dialog === 'courses' && <CoursesDialog provider={provider} onClose={close} />}
      {dialog === 'delete' && (
        <FormDialog
          title={`Supprimer ${provider.name} ?`}
          submitLabel="Supprimer"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={close}
          onSubmit={() => remove.mutate(undefined, { onSuccess: close })}
        >
          <p>
            Sa clé, ses modèles et {count(provider.courseIds.length, 'autorisation', 'autorisations')} seront effacés de StudyHub. Tes conversations et
            le journal restent. Ce qui a déjà été envoyé reste soumis aux conditions du fournisseur.
          </p>
        </FormDialog>
      )}
    </article>
  )
}
