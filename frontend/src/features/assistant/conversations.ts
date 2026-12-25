import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { api, apiEvents, errorMessage } from '../../lib/api'
import type { CloudMode, Conversation, ConversationDetails } from '../../lib/types'

const listKey = ['conversations', 'list'] as const
const detailsKey = (id: string) => ['conversations', 'details', id] as const

/** Sujet d'une conversation : un cours, une matière, ou aucun des deux. */
export type Scope = Pick<Conversation, 'courseId' | 'subjectId'>

export function useConversations() {
  return useQuery({ queryKey: listKey, queryFn: () => api<Conversation[]>('GET', '/conversations') })
}

export function useConversation(id: string | undefined) {
  return useQuery({
    queryKey: detailsKey(id ?? ''),
    queryFn: () => api<ConversationDetails>('GET', `/conversations/${id}`),
    enabled: id !== undefined,
  })
}

/** Enregistre une question. Sans `id`, commence une conversation. */
export function useAsk(id: string | undefined, scope: Scope) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (question: string) =>
      id
        ? api<ConversationDetails>('POST', `/conversations/${id}/messages`, { question })
        : api<ConversationDetails>('POST', '/conversations', { ...scope, question }),
    onSuccess: (details) => {
      client.setQueryData(detailsKey(details.conversation.id), details)
      void client.invalidateQueries({ queryKey: listKey })
    },
  })
}

export function useUpdateConversation({ id, title, courseId, subjectId }: Conversation) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (change: Partial<Scope & { title: string }>) =>
      api<Conversation>('PUT', `/conversations/${id}`, { title, courseId, subjectId, ...change }),
    onSuccess: (conversation) => {
      client.setQueryData<ConversationDetails>(detailsKey(id), (old) => old && { ...old, conversation })
      return client.invalidateQueries({ queryKey: listKey })
    },
  })
}

export function useDeleteConversation(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api('DELETE', `/conversations/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: listKey }),
  })
}

interface Live {
  conversationId: string
  text: string
  thinking: boolean
  /** Recherche dans les documents en cours. */
  searching: boolean
  /** Fournisseur en ligne qui répond, ou nul. */
  online: string | null
}

/** Erreur annoncée par le serveur. Pour `CLOUD_NOT_ALLOWED`, rien n'est parti et `courses` attendent un accord. */
export interface AnswerProblem {
  code: string
  message: string
  providerId?: string
  provider?: string
  courses?: { id: string; title: string }[]
}

class AnswerError extends Error {
  readonly problem: AnswerProblem

  constructor(problem: AnswerProblem) {
    super(problem.message)
    this.problem = problem
  }
}

export interface AnswerOptions {
  mode: CloudMode
  /** Modèle installé. Nul s'il n'y en a pas. */
  model: string | null
  cloudModelId: string | null
  /** En ligne, envoyer aussi les échanges sans cours restés sur l'ordinateur. */
  wholeHistory: boolean
  thinking: boolean
  /** Répondre seulement d'après les documents validés. */
  documents: boolean
}

/** Réponse en cours de rédaction. Quitter l'assistant l'arrête, et le serveur garde le début. */
export function useAnswer() {
  const client = useQueryClient()
  const [live, setLive] = useState<Live | null>(null)
  const [failure, setFailure] = useState<(AnswerProblem & { conversationId: string; options: AnswerOptions }) | null>(null)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => () => controller.current?.abort(), [])

  async function start(conversationId: string, options: AnswerOptions) {
    const abort = new AbortController()
    controller.current = abort
    setFailure(null)
    setLive({ conversationId, text: '', thinking: false, searching: options.documents, online: null })
    try {
      await receive(await apiEvents(`/conversations/${conversationId}/answer`, options, abort.signal), setLive)
    } catch (error) {
      if (abort.signal.aborted) return
      const problem = error instanceof AnswerError ? error.problem : { code: '', message: errorMessage(error) }
      setFailure({ ...problem, conversationId, options })
    }
    // Le texte en direct reste affiché jusqu'à l'arrivée de la réponse enregistrée.
    await Promise.all([
      client.invalidateQueries({ queryKey: detailsKey(conversationId) }),
      client.invalidateQueries({ queryKey: listKey }),
    ])
    if (!abort.signal.aborted) setLive(null)
  }

  const stop = useMutation({ mutationFn: (conversationId: string) => api('POST', `/conversations/${conversationId}/stop`) })

  return { live, failure, start, stop }
}

/** Un flux complet finit par `done` ou `error`. Toute autre fin est une coupure. */
export async function receive(
  events: AsyncIterable<{ event: string; data: unknown }>,
  update: (change: (live: Live | null) => Live | null) => void,
) {
  for await (const { event, data } of events) {
    if (event === 'done') return
    if (event === 'error') throw new AnswerError(data as AnswerProblem)
    if (event === 'thinking') update((live) => live && { ...live, thinking: true })
    if (event === 'route') {
      const { cloud, name } = data as { cloud: boolean; name: string }
      update((live) => live && { ...live, thinking: false, online: cloud ? name : null })
    }
    if (event === 'preparing') update((live) => live && { ...live, searching: false })
    if (event === 'token') {
      const { text } = data as { text: string }
      update((live) => live && { ...live, thinking: false, text: live.text + text })
    }
  }
  throw new Error('La réponse a été coupée. Vérifie que StudyHub est toujours démarré, puis réessaie.')
}
