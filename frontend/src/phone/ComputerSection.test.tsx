import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ComputerState } from './bridge'
import { ComputerSection } from './ComputerSection'

let state: ComputerState
const pair = vi.fn((code: string) => {
  state = { ...state, pairing: code.length === 19 }
  return state.pairing
})
const sync = vi.fn()

beforeEach(() => {
  state = { paired: false, syncedAt: 0, sharing: false, seen: null, pairing: false, percent: null, error: null }
  window.StudyHubAndroid = { computer: () => JSON.stringify(state), pair, sync } as unknown as typeof window.StudyHubAndroid
})

function change(next: Partial<ComputerState>) {
  state = { ...state, ...next }
  act(() => void window.dispatchEvent(new Event('ordinateur')))
}

it('associe avec un code complet, puis suit la synchronisation', async () => {
  render(<ComputerSection />)
  const field = screen.getByLabelText('Code affiché par l’ordinateur')
  await userEvent.type(field, 'ABCD')
  await userEvent.click(screen.getByRole('button', { name: 'Associer l’ordinateur' }))
  expect(screen.getByText(/^Ce code est incomplet/)).toBeVisible()
  await userEvent.clear(field)
  await userEvent.type(field, 'ABCD EFGH 1234 5678')
  await userEvent.click(screen.getByRole('button', { name: 'Associer l’ordinateur' }))
  expect(screen.getByText('Je ne trouve pas de partage de connexion actif sur ce téléphone.')).toBeVisible()
  change({ seen: 'partage annoncé : rien' })
  expect(screen.getByText(/partage annoncé : rien/)).toBeInTheDocument()
  change({ sharing: true })
  expect(screen.getByText(/^J’attends l’ordinateur/)).toBeVisible()
  change({ paired: true, pairing: false, percent: 40 })
  expect(screen.getByText(/en cours, 40 %/)).toBeVisible()
  change({ percent: null, syncedAt: Date.now() })
  expect(screen.getByText(/^Dernière synchronisation/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Synchroniser maintenant' }))
  expect(sync).toHaveBeenCalled()
})

it('montre la cause d’un refus', () => {
  state.error = 'Ce code n’est pas le bon.'
  render(<ComputerSection />)
  expect(screen.getByRole('alert')).toHaveTextContent('Ce code n’est pas le bon.')
})
