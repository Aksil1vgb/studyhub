import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { PhoneSection } from './PhoneSection'

const nothing = { known: false, reviews: 0, quizzes: 0, exercises: 0, exams: 0, notes: 0, seconds: 0, missing: 0 }

/** Choisit un fichier, le serveur répondant `reply`. Rend ce qui lui a été envoyé. */
async function choose(content: string, reply: object) {
  const sent = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(new Response(JSON.stringify(reply), { headers: { 'Content-Type': 'application/json' } })),
  )
  vi.stubGlobal('fetch', sent)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PhoneSection />
    </QueryClientProvider>,
  )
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
