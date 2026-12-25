import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { AiStatus, BenchmarkState } from '../../lib/types'

const statusKey = ['ai', 'status'] as const
const benchmarkKey = ['ai', 'benchmark'] as const

export function useAiStatus() {
  return useQuery({
    queryKey: statusKey,
    queryFn: () => api<AiStatus>('GET', '/ai/status'),
    // Ollama peut mettre quelques minutes à démarrer : l'assistant devient utilisable sans recharger la page.
    refetchInterval: (query) => (query.state.data?.available === false ? 10_000 : false),
  })
}

export function useChooseDefaultModel() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (model: string) => api('PUT', '/ai/default-model', { model }),
    onSuccess: () => client.invalidateQueries({ queryKey: statusKey }),
  })
}

export function useBenchmark() {
  return useQuery({
    queryKey: benchmarkKey,
    queryFn: () => api<BenchmarkState>('GET', '/ai/benchmark'),
    refetchInterval: (query) => (query.state.data?.running ? 1500 : false),
  })
}

export function useStartBenchmark() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (choice: { models: string[]; cloudModels?: string[] }) => api('POST', '/ai/benchmark', choice),
    onSettled: () => client.invalidateQueries({ queryKey: benchmarkKey }),
  })
}

export function useStopBenchmark() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api('POST', '/ai/benchmark/stop'),
    onSettled: () => client.invalidateQueries({ queryKey: benchmarkKey }),
  })
}
