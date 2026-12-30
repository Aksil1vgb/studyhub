import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { PhonesStatus } from '../../lib/types'
import { PhoneSection } from './PhoneSection'

const nothing = { known: false, reviews: 0, quizzes: 0, exercises: 0, exams: 0, notes: 0, seconds: 0, missing: 0 }

const alone: PhonesStatus = { phones: [], networks: ['Maison'], code: null }

/** Le serveur répond `reply(adresse, méthode)`. Rend ce qui lui a été demandé, sauf les lectures. */
function show(reply: (url: string, method?: string) => unknown) {
  const sent = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    if (init.method !== 'GET') void sent(url, init)
    return Promise.resolve(new Response(JSON.stringify(reply(url, init.method)), { headers: { 'Content-Type': 'application/json' } }))
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PhoneSection />
    </QueryClientProvider>,
  )
  return sent
}

/** Choisit un fichier, le serveur répondant `reply`. Rend ce qui lui a été envoyé. */
async function choose(content: string, reply: object) {
  const sent = show((url) => (url === '/api/phones' ? alone : reply))
  await userEvent.upload(screen.getByLabelText('Progression du téléphone'), new File([content], 'studyhub-telephone.json', { type: 'application/json' }))
  return sent
}

afterEach(() => vi.unstubAllGlobals())

it('envoie le fichier et dit ce qui a été ajouté', async () => {
  const sent = await choose('{"format":1}', { ...nothing, reviews: 12, quizzes: 1, notes: 2, seconds: 3600, missing: 1 })
  expect(await screen.findByText(/^Ajouté depuis le téléphone : 12 révisions, 1 série de QCM, 2 notes, .*d’étude\.$/)).toBeVisible()
  expect(screen.getByText(/^1 élément laissé de côté/)).toBeVisible()
  expect(sent.mock.calls[0]?.[0]).toBe('/api/backup/phone')
  expect(sent.mock.calls[0]?.[1].body).toBe('{"format":1}')
})

it('reconnaît une progression déjà ajoutée', async () => {
  await choose('{"format":1}', { ...nothing, known: true })
  expect(await screen.findByText('Cette progression a déjà été ajoutée. Rien n’a changé.')).toBeVisible()
})

it('refuse un autre fichier sans rien envoyer', async () => {
  const sent = await choose('PK', nothing)
  expect(await screen.findByRole('alert')).toHaveTextContent('Ce fichier n’est pas une progression du téléphone.')
  expect(sent).not.toHaveBeenCalled()
})

it('affiche un code à taper sur le téléphone', async () => {
  let status = alone
  const sent = show((_, method) => {
    if (method === 'POST') status = { ...alone, code: { value: 'ABCDEFGH12345678', expiresAt: '2026-12-30T12:00:00Z' } }
    return status
  })
  await userEvent.click(await screen.findByRole('button', { name: 'Associer un téléphone' }))
  expect(await screen.findByText('ABCD EFGH 1234 5678')).toBeVisible()
  expect(screen.getByText(/^Réseau actuel : Maison\./)).toBeVisible()
  expect(sent.mock.calls[0]?.[0]).toBe('/api/phones/code')
})

it('dissocie un téléphone', async () => {
  const phone = { device: 'd1', name: 'Pixel', network: 'Partage', pairedAt: '2026-12-30T12:00:00Z', lastSyncAt: null }
  const sent = show(() => ({ ...alone, phones: [phone] }))
  await userEvent.click(await screen.findByRole('button', { name: 'Dissocier Pixel' }))
  expect(sent.mock.calls[0]?.[0]).toBe('/api/phones/d1')
})

it('ne propose pas d’association si les réseaux sont inconnus', async () => {
  show(() => ({ ...alone, networks: null }))
  expect(await screen.findByText(/relance-le avec son icône/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Associer un téléphone' })).toBeNull()
})
