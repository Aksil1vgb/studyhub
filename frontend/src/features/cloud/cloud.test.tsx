import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../app/queryClient'
import type { Cloud } from '../../lib/types'
import { dollars, readAmount } from './cloud'
import { CloudPage } from './CloudPage'

let cloud: Cloud
const calls: { key: string; body: unknown }[] = []

beforeEach(() => {
  calls.length = 0
  cloud = {
    mode: 'LOCAL', cloudModelId: 'x1', monthlyLimit: 5, spentThisMonth: 0.004,
    providers: [{
      id: 'p1', name: 'Fournisseur', baseUrl: 'https://ia.example/v1', courseIds: [],
      models: [{ id: 'x1', providerId: 'p1', provider: 'Fournisseur', name: 'grand', inputPrice: 1, outputPrice: 2 }],
    }],
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`
    calls.push({ key, body: init.body ? JSON.parse(init.body as string) : undefined })
    const replies: Record<string, unknown> = {
      'GET /api/cloud': cloud,
      'GET /api/cloud/calls': [{
        createdAt: '2026-01-01T00:00:00Z', task: 'CHAT', provider: 'Fournisseur', model: 'grand', outcome: 'FAILED', courses: ['Graphes', null],
        promptTokens: null, outputTokens: null, cost: 0.02, costEstimated: true,
      }],
      'GET /api/ai/benchmark': { running: null, error: null, measures: [] },
      'GET /api/subjects?archived=false': [{ id: 's1', name: 'Algorithmique' }],
      'GET /api/courses': [{ id: 'k1', subjectId: 's1', title: 'Graphes' }, { id: 'k2', subjectId: 's1', title: 'Arbres' }],
      'POST /api/cloud/providers': { id: 'p2' },
    }
    if (init.method === 'GET' && !(key in replies)) throw new Error(`Appel inattendu : ${key}`)
    return new Response(JSON.stringify(replies[key] ?? {}), { headers: { 'Content-Type': 'application/json' } })
  })
})

const open = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <CloudPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )

it('lit les montants écrits à la française', () => {
  expect([readAmount('0,7'), readAmount('2.1'), readAmount('0'), readAmount(''), readAmount('-1'), readAmount('dix')]).toEqual([0.7, 2.1, 0, null, null, null])
  expect(dollars(0.004)).toBe('moins de 0,01 $')
})

it('ajoute un fournisseur connu avec ses modèles, sans autoriser aucun cours', async () => {
  cloud = { ...cloud, cloudModelId: null, providers: [] }
  open()
  expect(await screen.findByText('Aucun fournisseur : rien ne peut partir en ligne.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Ajouter un fournisseur' }))
  await userEvent.type(screen.getByLabelText('Clé d’API'), 'secret')
  await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }))
  await waitFor(() => expect(calls.filter((c) => c.key === 'POST /api/cloud/providers/p2/models')).toHaveLength(2))
  expect(calls.find((c) => c.key === 'POST /api/cloud/providers')?.body).toEqual({ name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', apiKey: 'secret' })
  expect(calls.some((c) => c.key.startsWith('PUT'))).toBe(false)
})

it('autorise les cours un par un ou par matière', async () => {
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Cours autorisés (0)' }))
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Graphes' }))
  await waitFor(() => expect(calls.filter((c) => c.key.startsWith('PUT')).map((c) => c.key)).toEqual(['PUT /api/cloud/providers/p1/courses/k1']))
  const all = screen.getByRole('button', { name: 'Tout autoriser dans Algorithmique' })
  await waitFor(() => expect(all).toBeEnabled())
  await userEvent.click(all)
  await waitFor(() => expect(calls.filter((c) => c.key.startsWith('PUT'))).toHaveLength(3))
})

it('règle le mode et le plafond, et refuse un montant illisible', async () => {
  open()
  const limit = await screen.findByLabelText('Plafond de dépense par mois, en dollars')
  await userEvent.clear(limit)
  await userEvent.type(limit, 'dix')
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(calls.some((c) => c.key.startsWith('PUT'))).toBe(false)
  await userEvent.clear(limit)
  await userEvent.type(limit, '2,5')
  await userEvent.click(screen.getByRole('radio', { name: /^Automatique/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.find((c) => c.key === 'PUT /api/cloud/settings')?.body).toEqual({ mode: 'AUTOMATIC', cloudModelId: 'x1', monthlyLimit: 2.5 }))
  expect(await screen.findByText('Réglages enregistrés.')).toBeInTheDocument()
})

it('montre dans le journal les cours envoyés, même supprimés', async () => {
  open()
  const table = await screen.findByRole('region', { name: 'Tableau des envois' })
  expect(within(table).getByText('Graphes, Cours supprimé')).toBeInTheDocument()
  expect(within(table).getByText('estimation')).toBeInTheDocument()
})
