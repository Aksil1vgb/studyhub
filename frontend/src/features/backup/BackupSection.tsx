import { Download } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { FormDialog } from '../../components/Dialog'
import { errorMessage } from '../../lib/api'
import { dateTime, fileSize } from '../../lib/format'
import { useBackupStatus, useDeleteSafetyCopy, useDownloadBackup, useRestoreBackup } from './backup'

export function BackupSection() {
  const status = useBackupStatus()
  const download = useDownloadBackup()
  const restore = useRestoreBackup()
  const deleteCopy = useDeleteSafetyCopy()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const copy = status.data?.safetyCopy

  return (
    <section aria-labelledby="sauvegarde" className="space-y-4">
      <h2 id="sauvegarde" className="text-xl font-semibold">
        Sauvegarde
      </h2>
      <p>
        La sauvegarde est un fichier ZIP avec tes matières, tes cours, tes notes, tes documents et ton activité. Garde-la ailleurs que sur cet
        ordinateur, par exemple sur une clé USB.
      </p>
      <p>Tu peux aussi l’ouvrir sans StudyHub : tes documents et tes notes y sont rangés par matière.</p>
      {status.data && (
        <p className="text-soft">
          {status.data.lastBackupAt ? `Dernière sauvegarde : ${dateTime(status.data.lastBackupAt)}.` : 'Tu n’as encore fait aucune sauvegarde.'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={download.isPending || restore.isPending} onClick={() => download.mutate()}>
          <Download size={18} aria-hidden /> Télécharger une sauvegarde
        </Button>
        <Button disabled={download.isPending || restore.isPending} onClick={() => input.current?.click()}>
          Restaurer une sauvegarde
        </Button>
        <input
          ref={input}
          type="file"
          accept=".zip"
          hidden
          aria-label="Sauvegarde à restaurer"
          onChange={(event) => {
            const chosen = event.target.files?.[0]
            event.target.value = ''
            restore.reset()
            if (chosen) setFile(chosen)
          }}
        />
      </div>
      <p role="status">
        {download.isPending && 'Préparation de la sauvegarde…'}
        {restore.isSuccess && 'Sauvegarde restaurée.'}
      </p>
      {(download.isError || deleteCopy.isError) && (
        <p role="alert" className="text-danger">
          {errorMessage(download.error ?? deleteCopy.error)}
        </p>
      )}
      {copy && (
        <div className="space-y-3 rounded-lg bg-panel p-4">
          <p>
            Avant ta dernière restauration, StudyHub a gardé une copie de tes données : {dateTime(copy.createdAt)}, {fileSize(copy.sizeBytes)}.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => window.location.assign('/api/backup/safety-copy')}>Télécharger la copie</Button>
            <Button variant="quiet" disabled={deleteCopy.isPending} onClick={() => deleteCopy.mutate()}>
              Supprimer la copie
            </Button>
          </div>
        </div>
      )}
      {file && (
        <FormDialog
          title="Remplacer toutes tes données ?"
          submitLabel={restore.isPending ? 'Restauration en cours…' : 'Remplacer mes données'}
          danger
          pending={restore.isPending}
          error={restore.error}
          onClose={() => !restore.isPending && setFile(null)}
          onSubmit={() => restore.mutate(file, { onSuccess: () => setFile(null) })}
        >
          <p>
            Tes matières, tes cours, tes notes et tes documents actuels seront remplacés par ceux de{' '}
            <strong className="wrap-anywhere">{file.name}</strong> ({fileSize(file.size)}).
          </p>
          <p>StudyHub garde d’abord une copie de tes données actuelles. Ton nom d’utilisateur et ton mot de passe ne changent pas.</p>
        </FormDialog>
      )}
    </section>
  )
}
