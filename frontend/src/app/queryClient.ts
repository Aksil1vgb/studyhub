import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { authKey } from '../features/auth/auth'
import { ApiError } from '../lib/api'

export function createQueryClient(): QueryClient {
  // Session expirée : on relit l'état de connexion, ce qui ramène à l'écran de connexion.
  const onError = (error: unknown) => {
    const signedIn = client.getQueryData<{ username: string | null }>(authKey)?.username
    if (error instanceof ApiError && error.status === 401 && signedIn) {
      void client.invalidateQueries({ queryKey: authKey })
    }
  }
  const client = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        // Une erreur 4xx ne se corrige pas en réessayant.
        retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
    },
  })
  return client
}
