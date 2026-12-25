# Données du serveur et streaming

Code compilé et testé par `tools/verify-skills`.

## Client HTTP

```ts
// fichier: frontend/src/lib/http.ts
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: Record<string, string>

  constructor(status: number, code: string, fields: Record<string, string> = {}) {
    super(code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

function csrfToken(): string | undefined {
  const cookie = document.cookie.split('; ').find((entry) => entry.startsWith('XSRF-TOKEN='))
  return cookie && decodeURIComponent(cookie.slice('XSRF-TOKEN='.length))
}

/** Le jeton CSRF est relu à chaque appel : il change à la connexion et à la déconnexion. */
export async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = csrfToken()
  if (token && !['GET', 'HEAD'].includes(init.method ?? 'GET')) headers.set('X-XSRF-TOKEN', token)
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json')
  const response = await fetch(path, { ...init, headers, credentials: 'same-origin' })
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    const code = response.status === 401 ? 'UNAUTHENTICATED' : (problem.code ?? 'UNEXPECTED')
    throw new ApiError(response.status, code, problem.fields)
  }
  return response
}

export async function json<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json() as Promise<T>
}
```

Au tout premier chargement, aucun cookie `XSRF-TOKEN` n'existe : fais un `GET` (la session courante, par exemple) avant la connexion.

## Types générés

`openapi-typescript` déclare TypeScript 5 comme dépendance. On l'exécute isolé pour ne pas entrer en conflit avec la version du projet :

```bash
npx --yes -p typescript@5.9 -p openapi-typescript@7.13.0 openapi-typescript http://localhost:8080/v3/api-docs -o src/lib/api-types.ts
```

Le fichier produit est versionné, et la CI vérifie qu'il est à jour. Les types s'utilisent ainsi : `components['schemas']['SubjectView']`.

## Requêtes

```ts
// fichier: frontend/src/features/subjects/queries.ts
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { json } from '../../lib/http'

export type Subject = { id: string; name: string; createdAt: string }

export const subjectQueries = {
  all: () => ['subjects'] as const,
  list: () =>
    queryOptions({
      queryKey: [...subjectQueries.all(), 'list'],
      queryFn: ({ signal }) => json<Subject[]>('/api/subjects', { signal }),
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: [...subjectQueries.all(), 'detail', id],
      queryFn: ({ signal }) => json<Subject>(`/api/subjects/${encodeURIComponent(id)}`, { signal }),
    }),
}

export function useCreateSubject() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (name: string) =>
      json<Subject>('/api/subjects', { method: 'POST', body: JSON.stringify({ name }) }),
    onSuccess: () => client.invalidateQueries({ queryKey: subjectQueries.all() }),
  })
}
```

Dans le projet, `Subject` vient des types générés. Transmettre `signal` annule la requête quand l'écran disparaît. Règle `retry` pour ne pas relancer les erreurs 4xx : elles échoueront encore.

## Lire un flux SSE

`EventSource` ne fait que des `GET`. Le contrat des événements est dans `springboot-architect/references/async-et-sse.md`.

```ts
// fichier: frontend/src/lib/sse.ts
export type SseEvent = { event: string; data: string }

/** Un bloc réseau peut couper un événement, une ligne ou même un caractère accentué. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return
      buffer += value
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() ?? ''
      for (const block of blocks) {
        let event = 'message'
        const data: string[] = []
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('event:')) event = line.slice(6).trim()
          if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
        }
        if (data.length > 0) yield { event, data: data.join('\n') }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}
```

```ts
// fichier: frontend/src/features/assistant/streamAnswer.ts
import { z } from 'zod'
import { request } from '../../lib/http'
import { readSse } from '../../lib/sse'

const sourcesSchema = z.array(
  z.object({
    ref: z.string(),
    documentId: z.string(),
    documentName: z.string(),
    pageStart: z.number(),
    pageEnd: z.number(),
    excerpt: z.string(),
  }),
)
export type Source = z.infer<typeof sourcesSchema>[number]

export type AnswerHandlers = {
  onSources: (sources: Source[]) => void
  onToken: (text: string) => void
}

export class AnswerError extends Error {}

/** Se termine normalement sur `done`. Toute autre fin est une erreur, y compris une coupure réseau. */
export async function streamAnswer(url: string, body: unknown, signal: AbortSignal, handlers: AnswerHandlers) {
  const response = await request(url, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { Accept: 'text/event-stream' },
    signal,
  })
  if (!response.body) throw new AnswerError('INTERRUPTED')
  for await (const { event, data } of readSse(response.body)) {
    const payload: unknown = JSON.parse(data)
    if (event === 'sources') handlers.onSources(sourcesSchema.parse(payload))
    if (event === 'token') handlers.onToken(z.object({ text: z.string() }).parse(payload).text)
    if (event === 'error') throw new AnswerError(z.object({ code: z.string() }).parse(payload).code)
    if (event === 'done') return
  }
  throw new AnswerError('INTERRUPTED')
}
```

Dans le composant : un `AbortController` par question, annulé par le bouton « Arrêter » et au démontage. Le texte déjà reçu reste affiché après une erreur. Pour un lecteur d'écran, annonce la fin de la réponse et non chaque jeton.
