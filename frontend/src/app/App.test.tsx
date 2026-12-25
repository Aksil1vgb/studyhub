import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { App } from './App'
import { createQueryClient } from './queryClient'

// Le fichier d’un écran chargé à la demande n’existe plus après une mise à jour.
vi.mock('../features/documents/DocumentPage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

type Handler = (body: unknown) => { status?: number; json?: unknown }
let routes: Record<string, Handler>
const calls: string[] = []

beforeEach(() => {
  calls.length = 0
  document.cookie = 'XSRF-TOKEN=jeton'
  window.history.replaceState(null, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`
    calls.push(key)
    const handler = routes[key]
    if (!handler) throw new Error(`Appel inattendu : ${key}`)
    const { status = 200, json } = handler(init.body ? JSON.parse(init.body as string) : undefined)
    if (init.method !== 'GET') expect((init.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('jeton')
    return new Response(json === undefined ? null : JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } })
  })
})

function start() {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <App />
    </QueryClientProvider>,
  )
}

it('crée le compte au premier démarrage, puis propose de créer une matière', async () => {
  routes = {
    'GET /api/auth/status': () => ({ json: { initialized: false, username: null } }),
    'POST /api/auth/setup': () => ({ status: 201, json: { initialized: true, username: 'etudiant' } }),
    'GET /api/subjects?archived=false': () => ({ json: [] }),
    'GET /api/courses': () => ({ json: [] }),
  }
  start()
  await userEvent.type(await screen.findByLabelText('Nom d’utilisateur'), 'etudiant')
  await userEvent.type(screen.getByLabelText('Mot de passe'), 'motdepasse')
  await userEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }))
  expect(await screen.findByText('Commence par une matière')).toBeInTheDocument()
})

it('affiche l’erreur du serveur à côté du champ concerné', async () => {
  routes = {
    'GET /api/auth/status': () => ({ json: { initialized: true, username: 'etudiant' } }),
    'GET /api/subjects?archived=false': () => ({ json: [] }),
    'GET /api/courses': () => ({ json: [] }),
    'POST /api/subjects': () => ({
      status: 400,
      json: { detail: 'Certains champs sont à corriger.', errors: { name: 'Donne un nom à la matière.' } },
    }),
  }
  start()
  await userEvent.click(await screen.findByRole('button', { name: 'Nouvelle matière' }))
  await userEvent.click(screen.getByRole('button', { name: 'Créer la matière' }))
  expect(await screen.findByLabelText('Nom')).toHaveAccessibleDescription('Donne un nom à la matière.')
})

it('revient à la connexion quand la session a expiré', async () => {
  let username: string | null = 'etudiant'
  routes = {
    'GET /api/auth/status': () => ({ json: { initialized: true, username } }),
    'GET /api/courses': () => ({ json: [] }),
    'GET /api/subjects?archived=false': () => {
      username = null
      return { status: 401 }
    },
  }
  start()
  expect(await screen.findByRole('button', { name: 'Se connecter' })).toBeInTheDocument()
})

it('propose de recharger quand un écran ne se charge plus après une mise à jour', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.history.replaceState(null, '', '/documents/1')
  routes = { 'GET /api/auth/status': () => ({ json: { initialized: true, username: 'etudiant' } }) }
  start()
  expect(await screen.findByRole('button', { name: 'Recharger la page' })).toBeInTheDocument()
  expect(screen.getByRole('navigation')).toBeInTheDocument()
})
