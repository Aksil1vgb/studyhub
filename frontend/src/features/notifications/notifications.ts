import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Notification } from '../../lib/types'

const key = ['notifications'] as const
const POLL_MS = 10_000

export function useNotifications() {
  return useQuery({ queryKey: key, queryFn: () => api<Notification[]>('GET', '/notifications'), refetchInterval: POLL_MS })
}

/** `until` : date de la plus récente affichée. Une autre, arrivée entre-temps, reste à voir. */
export function useMarkRead() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (until: string) => api('POST', '/notifications/read', { until }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  })
}

export function useClearNotifications() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (until: string) => api('DELETE', `/notifications?until=${encodeURIComponent(until)}`),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  })
}
