import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Cloud, CloudCall, CloudMode, CloudModel, CloudProvider } from '../../lib/types'

const cloudKey = ['cloud'] as const

export function useCloud() {
  return useQuery({ queryKey: [...cloudKey, 'overview'], queryFn: () => api<Cloud>('GET', '/cloud') })
}

export function useCloudCalls() {
  return useQuery({ queryKey: [...cloudKey, 'calls'], queryFn: () => api<CloudCall[]>('GET', '/cloud/calls') })
}

/** Après chaque changement, l'état et le journal sont relus. */
function useCloudMutation<Input, Output = void>(mutationFn: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  return useMutation({ mutationFn, onSettled: () => client.invalidateQueries({ queryKey: cloudKey }) })
}

export interface ProviderInput {
  name: string
  baseUrl: string
  apiKey: string
  models: ModelInput[]
}

export type ModelInput = Pick<CloudModel, 'name' | 'inputPrice' | 'outputPrice'>

export function useAddProvider() {
  return useCloudMutation(async ({ models, ...input }: ProviderInput) => {
    const provider = await api<Pick<CloudProvider, 'id'>>('POST', '/cloud/providers', input)
    for (const model of models) await api('POST', `/cloud/providers/${provider.id}/models`, model)
  })
}

export function useUpdateProvider(id: string) {
  return useCloudMutation((input: { name: string; apiKey: string }) => api('PUT', `/cloud/providers/${id}`, input))
}

export function useDeleteProvider(id: string) {
  return useCloudMutation(() => api('DELETE', `/cloud/providers/${id}`))
}

/** Noms donnés par le fournisseur. Seule la clé lui est envoyée. */
export function useAvailableModels(providerId: string) {
  return useQuery({
    queryKey: [...cloudKey, 'available', providerId],
    queryFn: () => api<string[]>('GET', `/cloud/providers/${providerId}/available-models`),
    retry: false,
    staleTime: Infinity,
  })
}

export function useSaveCloudModel(providerId: string) {
  return useCloudMutation((input: ModelInput) => api('POST', `/cloud/providers/${providerId}/models`, input))
}

export function useDeleteCloudModel() {
  return useCloudMutation((id: string) => api('DELETE', `/cloud/models/${id}`))
}

export function useSaveCloudSettings() {
  return useCloudMutation((input: { mode: CloudMode; cloudModelId: string | null; monthlyLimit: number }) => api('PUT', '/cloud/settings', input))
}

export function useAllowCourses(providerId: string) {
  return useCloudMutation(async ({ courseIds, allowed }: { courseIds: string[]; allowed: boolean }) => {
    for (const id of courseIds) await api(allowed ? 'PUT' : 'DELETE', `/cloud/providers/${providerId}/courses/${id}`)
  })
}

export function dollars(value: number): string {
  if (value > 0 && value < 0.01) return 'moins de 0,01 $'
  return `${value.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`
}

/** « 0,7 » ou « 0.7 ». Nul si ce n'est pas un nombre positif. */
export function readAmount(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(value) && value >= 0 ? value : null
}

export function host(url: string): string {
  return new URL(url).host
}
