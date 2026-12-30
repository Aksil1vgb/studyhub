import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../app/queryClient'
import { readSse } from '../../lib/sse'
import type { AiStatus, Cloud, Message, MessageSource, SearchStatus } from '../../lib/types'
import { AssistantPage } from './AssistantPage'
import { closest } from './search'

const encoder = new TextEncoder()
const event = (name: string, data: unknown) => `event:${name}\ndata:${JSON.stringify(data)}\n\n`

const conversation = { id: 'c1', title: 'Un graphe ?', courseId: null, subjectId: null, model: null, updatedAt: '2026-01-01T00:00:00Z' }
const question: Message = {
  id: 'm1', role: 'USER', content: 'Un graphe ?', status: 'COMPLETE', model: null, cloud: null, durationMs: null, createdAt: '2026-01-01T00:00:00Z',
  origin: 'GENERAL', sources: [], provider: null, route: null, aboutCourse: false,
}
const reply: Message = { ...question, id: 'm2', role: 'ASSISTANT', content: 'Des sommets et des arêtes.', model: 'qwen3:8b', cloud: false, durationMs: 1500 }

let status: AiStatus
let messages: Message[]
let search: SearchStatus
let cloud: Cloud
let stream: ReadableStreamDefaultController<Uint8Array>
let signal: AbortSignal | undefined
/** Réponse en cours sur le serveur, demandée par une page fermée depuis. */
let answering: boolean
const calls: { key: string; body: unknown }[] = []

beforeEach(() => {
  calls.length = 0
  messages = []
  answering = false
  search = { courses: [], waiting: 0, problem: null, failures: [] }
  cloud = { mode: 'LOCAL', cloudModelId: null, monthlyLimit: 5, spentThisMonth: 0, providers: [] }
  vi.stubGlobal('scrollTo', vi.fn())
  status = {
    available: true, problem: null, version: '1', defaultModel: 'qwen3:8b',
    models: [{ name: 'qwen3:8b', sizeBytes: 5e9, parameters: '8B', quantization: 'Q4', thinking: true, alwaysThinking: false, loaded: null }],
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`
    calls.push({ key, body: init.body ? JSON.parse(init.body as string) : undefined })
    if (key === 'GET /api/conversations/c1/answer' && !answering) return new Response(null, { status: 204 })
    if (key === 'POST /api/conversations/c1/answer' && answering)
      return new Response('{"detail":"Une réponse est déjà en cours dans cette conversation."}', { status: 409, headers: { 'Content-Type': 'application/problem+json' } })
    if (key.endsWith(' /api/conversations/c1/answer')) {
      signal = init.signal ?? undefined
      return new Response(new ReadableStream<Uint8Array>({ start: (c) => void (stream = c) }), { headers: { 'Content-Type': 'text/event-stream' } })
    }
    if (key === 'POST /api/conversations') messages = [question]
    const replies: Record<string, unknown> = {
      'GET /api/ai/status': status,
      'GET /api/search/status': search,
      'GET /api/cloud': cloud,
      'PUT /api/cloud/providers/p1/courses/k1': {},
      'GET /api/subjects?archived=false': [],
      'GET /api/courses': [],
      'GET /api/conversations': messages.length ? [conversation] : [],
      'GET /api/conversations/c1': { conversation, messages, answering },
      'POST /api/conversations': { conversation, messages, answering },
    }
    if (!(key in replies)) throw new Error(`Appel inattendu : ${key}`)
    return new Response(JSON.stringify(replies[key]), { headers: { 'Content-Type': 'application/json' } })
  })
})

function open(url = '/assistant') {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="assistant/:conversationId?" element={<AssistantPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const push = (...events: string[]) => stream.enqueue(encoder.encode(events.join('')))

it('recolle un événement coupé au milieu d’un caractère accentué', async () => {
  const bytes = encoder.encode(event('token', { text: 'été\nfin' }) + event('done', {}))
  const cut = bytes.indexOf(0xc3) + 1
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes.slice(0, cut))
      c.enqueue(bytes.slice(cut))
      c.close()
    },
  })
  const events = []
  for await (const e of readSse(body)) events.push(e)
  expect(events).toEqual([{ event: 'token', data: { text: 'été\nfin' } }, { event: 'done', data: {} }])
})

it('commence une conversation et affiche la réponse au fil de l’eau', async () => {
  open()
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Réfléchir avant' }))
  await userEvent.type(screen.getByLabelText('Ta question'), 'Un graphe ?{Enter}')
  expect(await screen.findByText('Le modèle se prépare…')).toBeInTheDocument()
  expect(calls.find((c) => c.key.endsWith('/answer'))?.body).toEqual({
    mode: 'LOCAL', model: 'qwen3:8b', cloudModelId: null, thinking: true, documents: false, wholeHistory: false,
  })
  push(event('thinking', {}))
  expect(await screen.findByText('Le modèle réfléchit…')).toBeInTheDocument()
  push(event('token', { text: 'Des sommets ' }), event('token', { text: 'et des arêtes.' }))
  expect(await screen.findByText('Des sommets et des arêtes.')).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Arrêter' })).toBeInTheDocument()
  messages = [question, reply]
  push(event('done', {}))
  expect(await screen.findByText(/qwen3:8b, sur ton ordinateur, 1,5 s/)).toBeInTheDocument()
  expect(screen.getByLabelText('Ta question')).toHaveValue('')
})

it('garde la question et propose de recommencer après une erreur', async () => {
  messages = [question]
  open('/assistant/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Demander la réponse' }))
  await waitFor(() => expect(signal).toBeDefined())
  push(event('error', { code: 'AI_UNAVAILABLE', message: 'Ollama ne répond pas.' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Ollama ne répond pas.')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Demander la réponse' })).toBeEnabled())
})

it('signale un flux coupé avant la fin', async () => {
  messages = [question]
  signal = undefined
  open('/assistant/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Demander la réponse' }))
  await waitFor(() => expect(signal).toBeDefined())
  push(event('token', { text: 'Des' }))
  stream.close()
  expect(await screen.findByRole('alert')).toHaveTextContent('La réponse a été coupée.')
})

it('cesse seulement de lire la réponse quand on quitte la page', async () => {
  messages = [question]
  signal = undefined
  const view = open('/assistant/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Demander la réponse' }))
  await waitFor(() => expect(signal).toBeDefined())
  view.unmount()
  expect(signal).toHaveProperty('aborted', true)
  expect(calls.some((c) => c.key.endsWith('/stop'))).toBe(false)
})

it('retrouve la réponse en cours quand on revient', async () => {
  messages = [question]
  answering = true
  open('/assistant/c1')
  expect(await screen.findByRole('button', { name: 'Arrêter' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Demander la réponse' })).not.toBeInTheDocument()
  await waitFor(() => expect(calls.some((c) => c.key === 'GET /api/conversations/c1/answer')).toBe(true))
  push(event('token', { text: 'Des sommets ' }), event('token', { text: 'et des arêtes.' }))
  expect(await screen.findByText('Des sommets et des arêtes.')).toBeInTheDocument()
  messages = [question, reply]
  answering = false
  push(event('done', {}))
  expect(await screen.findByText(/qwen3:8b, sur ton ordinateur, 1,5 s/)).toBeInTheDocument()
  expect(answers()).toHaveLength(1)
})

it('montre la réponse finie juste avant le retour', async () => {
  messages = [question]
  answering = true
  open('/assistant/c1')
  // Finie entre la lecture de la conversation et la demande de suivi.
  await waitFor(() => expect(calls.some((c) => c.key === 'GET /api/conversations/c1')).toBe(true))
  messages = [question, reply]
  answering = false
  expect(await screen.findByText('Des sommets et des arêtes.')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('suit la réponse au lieu d’annoncer qu’elle est déjà en cours', async () => {
  messages = [question]
  open('/assistant/c1')
  const ask = await screen.findByRole('button', { name: 'Demander la réponse' })
  answering = true
  await userEvent.click(ask)
  await waitFor(() => expect(calls.some((c) => c.key === 'GET /api/conversations/c1/answer')).toBe(true))
  push(event('token', { text: 'Des sommets' }))
  expect(await screen.findByText('Des sommets')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('reste lisible quand Ollama est arrêté', async () => {
  status = { available: false, problem: 'Ollama ne répond pas.', version: null, defaultModel: null, models: [] }
  messages = [question, reply]
  open('/assistant/c1')
  expect(await screen.findByRole('alert')).toHaveTextContent('Ollama ne répond pas.')
  expect(await screen.findByText('Des sommets et des arêtes.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled()
})

const source: MessageSource = {
  number: 1, cited: true, documentId: 'd1', title: 'Graphes', section: '1 Notions › 1.1 Sommets', pageStart: 3, pageEnd: 4, excerpt: 'Un graphe a des sommets.',
}

it('répond avec les documents et mène au passage cité', async () => {
  search = { courses: [{ courseId: 'c', documents: 2 }], waiting: 1, problem: null, failures: [] }
  messages = [question]
  open('/assistant/c1')
  expect(await screen.findByText(/cherchée dans 2 documents validés.*1 document validé se prépare\./)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Demander la réponse' }))
  expect(await screen.findByText('Recherche dans tes documents…')).toBeInTheDocument()
  expect(calls.find((c) => c.key.endsWith('/answer'))?.body).toMatchObject({ documents: true })
  push(event('preparing', {}))
  expect(await screen.findByText('Le modèle se prépare…')).toBeInTheDocument()
  messages = [question, { ...reply, origin: 'DOCUMENTS', content: 'Des sommets [S1]. `t[S1]`', sources: [source, { ...source, number: 2, cited: false, documentId: null }] }]
  push(event('token', { text: 'Des sommets [S1].' }), event('done', {}))
  await userEvent.click(await screen.findByRole('button', { name: 'Voir le passage 1' }))
  expect(screen.getByText('Un graphe a des sommets.', { selector: 'section *' }).closest('li')).toHaveFocus()
  expect(screen.getByRole('link', { name: 'Graphes, pages 3 à 4' })).toHaveAttribute('href', '/documents/d1?page=3')
  expect(screen.getByText('t[S1]')).toBeInTheDocument()
  expect(screen.getByText('1 autre passage consulté, sans être cité')).toBeInTheDocument()
  expect(screen.getByText('D’après tes documents')).toBeInTheDocument()
})

it('propose de répondre sans les documents quand ils n’en parlent pas', async () => {
  search = { courses: [{ courseId: 'c', documents: 1 }], waiting: 0, problem: null, failures: [] }
  messages = [question, { ...reply, origin: 'NOT_FOUND', content: 'Je ne trouve pas la réponse dans tes documents.', model: null, cloud: null }]
  open('/assistant/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Répondre sans mes documents' }))
  await waitFor(() => expect(calls.find((c) => c.key.endsWith('/answer'))?.body).toMatchObject({ documents: false }))
})

it('montre d’abord la phrase qui justifie la réponse', () => {
  const excerpt = 'Le système partage le temps.\nOn appelle quantum la durée maximale. Un exemple suit.'
  expect(closest(excerpt, 'Le quantum est une durée maximale.')).toBe('… On appelle quantum la durée maximale. Un exemple suit.')
  expect(closest(excerpt, 'Rien.')).toBe(excerpt)
})

const withProvider = (mode: Cloud['mode']): Cloud => ({
  mode, cloudModelId: 'x1', monthlyLimit: 5, spentThisMonth: 0,
  providers: [{
    id: 'p1', name: 'Fournisseur', baseUrl: 'https://ia.example/v1', courseIds: [],
    models: [{ id: 'x1', providerId: 'p1', provider: 'Fournisseur', name: 'grand', inputPrice: 1, outputPrice: 2 }],
  }],
})
const answers = () => calls.filter((c) => c.key.endsWith('/answer')).map((c) => c.body)

it('ne parle pas d’envoi en ligne sans fournisseur', async () => {
  open()
  expect(await screen.findByRole('combobox', { name: 'Modèle' })).toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: 'Où répondre' })).not.toBeInTheDocument()
})

it('demande un accord avant d’envoyer un cours, puis envoie', async () => {
  cloud = withProvider('CLOUD')
  messages = [question]
  open('/assistant/c1')
  expect(await screen.findByText(/Ta question partira chez Fournisseur\./)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Demander la réponse' }))
  await waitFor(() => expect(answers()).toHaveLength(1))
  expect(answers()[0]).toMatchObject({ mode: 'CLOUD', cloudModelId: 'x1', wholeHistory: false })
  push(event('error', {
    code: 'CLOUD_NOT_ALLOWED', message: 'Rien n’est parti.', providerId: 'p1', provider: 'Fournisseur', courses: [{ id: 'k1', title: 'Graphes' }],
  }))
  await userEvent.click(await screen.findByRole('button', { name: 'Autoriser pour Fournisseur…' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Graphes')
  expect(calls.some((c) => c.key.startsWith('PUT'))).toBe(false)
  await userEvent.click(screen.getByRole('button', { name: 'Autoriser et envoyer' }))
  await waitFor(() => expect(answers()).toHaveLength(2))
  expect(calls.findIndex((c) => c.key === 'PUT /api/cloud/providers/p1/courses/k1')).toBeLessThan(calls.findLastIndex((c) => c.key.endsWith('/answer')))
  push(event('route', { cloud: true, name: 'Fournisseur' }))
  expect(await screen.findByText('Fournisseur prépare sa réponse…')).toBeInTheDocument()
})

it('repasse sur l’ordinateur après un échec en ligne, seulement sur demande', async () => {
  cloud = withProvider('CLOUD')
  messages = [question]
  open('/assistant/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Demander la réponse' }))
  await waitFor(() => expect(answers()).toHaveLength(1))
  push(event('error', { code: 'CLOUD_FAILED', message: 'Clé refusée.' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Clé refusée.')
  expect(answers()).toHaveLength(1)
  await userEvent.click(screen.getByRole('button', { name: 'Répondre sur mon ordinateur' }))
  await waitFor(() => expect(answers()).toHaveLength(2))
  expect(answers()[1]).toMatchObject({ mode: 'LOCAL', model: 'qwen3:8b', cloudModelId: null })
})

it('reste utilisable en ligne quand Ollama est arrêté', async () => {
  status = { available: false, problem: 'Ollama ne répond pas.', version: null, defaultModel: null, models: [] }
  cloud = withProvider('CLOUD')
  open()
  await userEvent.type(await screen.findByLabelText('Ta question'), 'Un graphe ?')
  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeEnabled()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Où répondre' }), 'LOCAL')
  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('Ollama ne répond pas.')
})

it('n’envoie les échanges restés sur l’ordinateur que si on coche la case', async () => {
  cloud = withProvider('CLOUD')
  messages = [question, reply, { ...question, id: 'm3', content: 'Et un arbre ?' }]
  open('/assistant/c1')
  const box = await screen.findByRole('checkbox', { name: 'Envoyer aussi 1 échange resté ici' })
  expect(box).not.toBeChecked()
  await userEvent.click(box)
  await userEvent.click(screen.getByRole('button', { name: 'Demander la réponse' }))
  await waitFor(() => expect(answers()[0]).toMatchObject({ wholeHistory: true }))
})

it('dit qui a répondu et pourquoi', async () => {
  messages = [question, { ...reply, cloud: true, model: 'grand', provider: { id: 'p1', name: 'Fournisseur' }, route: 'DEMANDING' }]
  open('/assistant/c1')
  expect(await screen.findByText(/grand, en ligne chez Fournisseur, 1,5 s.*Question difficile, envoyée en ligne\./)).toBeInTheDocument()
})
