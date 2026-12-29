import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../../lib/api'
import { localDay } from '../../lib/format'
import type { BackupStatus, PhoneProgress } from '../../lib/types'
import { authKey } from '../auth/auth'

const backupKey = ['backup'] as const

export function useBackupStatus() {
  return useQuery({ queryKey: backupKey, queryFn: () => api<BackupStatus>('GET', '/backup') })
}

/** Prépare l'archive sur le serveur, puis laisse le navigateur la télécharger. */
export function useDownloadBackup() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api('POST', '/backup'),
    onSuccess: () => {
      const link = document.createElement('a')
      link.href = '/api/backup/file'
      link.download = `studyhub-${localDay(new Date())}.zip`
      link.click()
      client.setQueryData<BackupStatus>(backupKey, (old) => old && { ...old, lastBackupAt: new Date().toISOString() })
    },
  })
}

export function useRestoreBackup() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => api('POST', '/backup/restore', file),
    onSuccess: async () => {
      // Toutes les données ont changé : on ne garde en mémoire que la connexion.
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== authKey[0] && query.queryKey[0] !== backupKey[0] })
      await client.invalidateQueries({ queryKey: backupKey })
    },
  })
}

export function useAddPhoneProgress() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      let content: unknown
      try {
        content = JSON.parse(await file.text())
      } catch {
        throw new ApiError(422, 'Ce fichier n’est pas une progression du téléphone. Choisis celui que tu as enregistré dans les paramètres de l’application.')
      }
      return api<PhoneProgress>('POST', '/backup/phone', content)
    },
    onSuccess: () => client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== authKey[0] }),
  })
}

export function useDeleteSafetyCopy() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api('DELETE', '/backup/safety-copy'),
    onSuccess: () => client.invalidateQueries({ queryKey: backupKey }),
  })
}
