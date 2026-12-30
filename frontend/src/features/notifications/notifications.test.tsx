import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sinceDay } from '../../lib/format'
import type { Notification } from '../../lib/types'
import { NotificationBell } from './NotificationBell'

vi.unmock('./NotificationBell')

let stored: Notification[] = []
let failing = false
const calls: string[] = []

const notification = (id: string, more: Partial<Notification>): Notification => ({
  id, kind: 'QUIZ', failed: false, title: id, detail: '', link: '/', courseTitle: null, createdAt: '2026-12-30T14:00:00.123456Z', read: false, ...more,
})

function Where() {
  return <p>Page {useLocation().pathname}</p>
}

function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <NotificationBell />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  failing = false
  calls.length = 0
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url} ${String(init.body ?? '')}`.trim())
    if (failing) return new Response(JSON.stringify({ detail: 'Base arrêtée' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
    if (init.method === 'POST') stored = stored.map((n) => ({ ...n, read: true }))
    if (init.method === 'DELETE') stored = []
    return init.method === 'GET'
      ? new Response(JSON.stringify(stored), { headers: { 'Content-Type': 'application/json' } })
      : new Response(null, { status: 204 })
  })
})
afterEach(() => vi.unstubAllGlobals())

it('compte celles à voir, les marque vues à l’ouverture et ouvre la page', async () => {
  stored = [
    notification('QCM prêt : 5 nouvelles questions', { link: '/cours/c/qcm', courseTitle: 'Graphes' }),
    notification('Synthèse prête', { read: true, createdAt: '2026-12-29T10:00:00Z' }),
  ]
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 à voir' }))
  // La date est renvoyée telle quelle : l'arrondir à la milliseconde laisserait la plus récente à voir.
  expect(calls).toContain('POST /api/notifications/read {"until":"2026-12-30T14:00:00.123456Z"}')
  expect(await screen.findByRole('button', { name: 'Notifications' })).toHaveAttribute('aria-expanded', 'true')
  const list = within(screen.getByRole('region', { name: 'Notifications' }))
  expect(list.getAllByText('Nouveau :')).toHaveLength(1)
  await userEvent.click(list.getByRole('link', { name: /QCM prêt.*Graphes/ }))
  expect(screen.getByText('Page /cours/c/qcm')).toBeVisible()
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
})

it('efface tout, puis explique la liste vide', async () => {
  stored = [notification('Synchronisation faite', { kind: 'SYNC', read: true })]
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Notifications' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Tout effacer' }))
  expect(calls).toContain('DELETE /api/notifications?until=2026-12-30T14%3A00%3A00.123456Z')
  expect(await screen.findByText(/^Rien pour l’instant/)).toBeVisible()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
})

it('affiche l’erreur du serveur', async () => {
  failing = true
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Notifications' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Base arrêtée')
})

it('dit le jour et l’heure', () => {
  const now = new Date(2026, 11, 30, 16, 0)
  expect(sinceDay(new Date(2026, 11, 30, 15, 2).toISOString(), now)).toBe('aujourd’hui à 15:02')
  expect(sinceDay(new Date(2026, 11, 29, 9, 30).toISOString(), now)).toBe('hier à 09:30')
  expect(sinceDay(new Date(2026, 11, 24, 18, 10).toISOString(), now)).toBe('24 déc. à 18:10')
})
