import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { AuthStatus } from '../../lib/types'
import { forgetAll } from '../resume/resume'

export const authKey = ['auth'] as const

export function useAuthStatus() {
  return useQuery({ queryKey: authKey, queryFn: () => api<AuthStatus>('GET', '/auth/status'), staleTime: Infinity })
}

export function useSignIn(path: '/auth/login' | '/auth/setup') {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (credentials: { username: string; password: string }) => api<AuthStatus>('POST', path, credentials),
    onSuccess: (status) => client.setQueryData(authKey, status),
  })
}

export function useSignOut() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      await api('POST', '/auth/logout')
      // La déconnexion efface le jeton CSRF : cette lecture en fournit un nouveau pour la prochaine connexion.
      return api<AuthStatus>('GET', '/auth/status')
    },
    onSuccess: (status) => {
      client.setQueryData(authKey, status)
      // Rien de ce qui a été lu ne doit rester en mémoire après la déconnexion.
      forgetAll()
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== authKey[0] })
    },
  })
}
