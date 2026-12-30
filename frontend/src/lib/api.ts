import { phone } from './phone'
import { readSse, type SseEvent } from './sse'

/** Erreur renvoyée par l'API, avec un message affichable tel quel. */
export class ApiError extends Error {
  readonly status: number
  readonly fields: Record<string, string>

  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

function csrfToken(): string | undefined {
  const match = /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)
  return match?.[1] && decodeURIComponent(match[1])
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'

/** `body` : un formulaire, une archive ZIP (Blob), ou toute valeur à convertir en JSON. */
async function request(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const response = phone ? await (await import('../phone/server')).respond(method, path, body) : await send(method, path, body, signal)
  if (!response.ok) {
    const problem = ((await readJson(response)) ?? {}) as { detail?: string; errors?: Record<string, string> }
    throw new ApiError(response.status, problem.detail ?? defaultMessage(response.status), problem.errors)
  }
  return response
}

async function send(method: Method, path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const isRaw = body instanceof FormData || body instanceof Blob
  const headers: Record<string, string> = { Accept: 'application/json, application/problem+json, text/plain, text/event-stream' }
  // Pour un formulaire, le navigateur écrit lui-même l'en-tête, qui contient un séparateur.
  // Windows donne parfois un autre type aux ZIP : on n'utilise pas celui du fichier.
  if (body instanceof Blob) headers['Content-Type'] = 'application/zip'
  else if (body !== undefined && !isRaw) headers['Content-Type'] = 'application/json'
  const token = csrfToken()
  if (method !== 'GET' && token) headers['X-XSRF-TOKEN'] = token

  try {
    return await fetch(`/api${path}`, { method, headers, body: body === undefined || isRaw ? body : JSON.stringify(body), signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError(0, 'StudyHub ne répond pas. Vérifie que l’application est démarrée.')
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  return text && response.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : undefined
}

export async function api<T = void>(method: Method, path: string, body?: unknown): Promise<T> {
  return (await readJson(await request(method, path, body))) as T
}

export async function apiText(path: string): Promise<string> {
  return (await request('GET', path)).text()
}

/** Réponse lue au fil de l'eau, ou nulle si le serveur n'a rien à envoyer. La lecture s'arrête quand `signal` est annulé. */
export async function apiEvents(method: Method, path: string, body: unknown, signal: AbortSignal): Promise<AsyncGenerator<SseEvent> | null> {
  const response = await request(method, path, body, signal)
  if (response.status === 204) return null
  if (!response.body) throw new ApiError(0, 'La réponse est vide.')
  return readSse(response.body)
}

function defaultMessage(status: number): string {
  if (status === 401) return 'Ta session a expiré. Reconnecte-toi.'
  if (status === 403) return 'Action refusée. Recharge la page, puis réessaie.'
  if (status === 413) return 'Ce fichier est trop volumineux.'
  if (status >= 502) return 'Le backend ne répond pas. Attends quelques secondes, puis réessaie.'
  return `L’opération a échoué (erreur ${status}).`
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'L’opération a échoué.'
}
