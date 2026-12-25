import { useEffect, useSyncExternalStore } from 'react'

export type DraftState<Fields> = Fields & {
  status: 'saved' | 'unsaved' | 'saving' | 'failed'
  error?: unknown
}

export const draftStatus = { saved: 'Enregistré', unsaved: 'Modification en cours', saving: 'Enregistrement…', failed: 'Pas enregistré' }

/**
 * Texte enregistré peu après la dernière frappe.
 * Un seul enregistrement à la fois : chacun part de ce que le précédent a renvoyé.
 */
export class Draft<Item extends object, Key extends keyof Item> {
  private state: DraftState<Pick<Item, Key>>
  private saved: Item
  private timer?: ReturnType<typeof setTimeout>
  private running: Promise<boolean> | null = null
  private readonly listeners = new Set<() => void>()
  private readonly keys: Key[]
  private readonly persist: (item: Item) => Promise<Item>
  private readonly delay: number

  /** `keys` : champs que la personne modifie. */
  constructor(item: Item, keys: Key[], persist: (item: Item) => Promise<Item>, delay = 800) {
    this.saved = item
    this.keys = keys
    this.persist = persist
    this.delay = delay
    this.state = { ...this.pick(item), status: 'saved' }
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  readonly snapshot = () => this.state

  edit(change: Partial<Pick<Item, Key>>) {
    this.set({ ...this.state, ...change, status: 'unsaved', error: undefined })
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), this.delay)
  }

  /** Enregistre tout de suite. Renvoie false si le texte n'a pas pu être enregistré. */
  flush(): Promise<boolean> {
    clearTimeout(this.timer)
    this.running ??= this.saveAll().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async saveAll(): Promise<boolean> {
    // Une frappe pendant l'envoi relance un tour.
    while (this.keys.some((key) => this.state[key] !== this.saved[key])) {
      const sent = this.pick(this.state)
      this.set({ ...this.state, status: 'saving', error: undefined })
      try {
        // Le serveur peut retirer des espaces : on compare au texte envoyé.
        this.saved = { ...(await this.persist({ ...this.saved, ...sent })), ...sent }
      } catch (error) {
        this.set({ ...this.state, status: 'failed', error })
        return false
      }
    }
    this.set({ ...this.state, status: 'saved', error: undefined })
    return true
  }

  private pick(source: Pick<Item, Key>): Pick<Item, Key> {
    return Object.fromEntries(this.keys.map((key) => [key, source[key]])) as Pick<Item, Key>
  }

  private set(state: DraftState<Pick<Item, Key>>) {
    this.state = state
    this.listeners.forEach((listener) => listener())
  }
}

/** Texte à jour. Changer de page dans l'application enregistre ; fermer l'onglet trop tôt demande confirmation. */
export function useDraft<Item extends object, Key extends keyof Item>(draft: Draft<Item, Key>): DraftState<Pick<Item, Key>> {
  const state = useSyncExternalStore(draft.subscribe, draft.snapshot)
  useEffect(() => () => void draft.flush(), [draft])
  const { status } = state
  useEffect(() => {
    if (status === 'saved') return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [status])
  return state
}
