import { useEffect, useSyncExternalStore } from 'react'

/** Travail commencé et quitté, à retrouver depuis toutes les pages. */
export interface Current {
  /** Adresse sans la question : elle désigne le travail. */
  path: string
  search?: string
  detail: string
}
export type Kind = 'quiz' | 'exercise'
type Work = Partial<Record<Kind, Current>>

// Dans le navigateur : un rechargement ou une mise à jour de StudyHub ne l'efface pas.
const KEY = 'studyhub-en-cours'
const CHOICES = 'studyhub-choix'
const listeners = new Set<() => void>()

function read<T extends object>(key: string): Partial<T> {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}) as Partial<T>
  } catch {
    return {}
  }
}

function save(work: Work) {
  const text = JSON.stringify(work)
  if (text === localStorage.getItem(KEY)) return
  localStorage.setItem(KEY, text)
  listeners.forEach((listener) => listener())
}

const keep = (kind: Kind, current: Current) => save({ ...read<Work>(KEY), [kind]: current })

/** Avec `path`, oublie seulement ce travail-là. */
export function forget(kind: Kind, path?: string) {
  const { [kind]: current, ...others } = read<Work>(KEY)
  if (current && (!path || current.path === path)) save(others)
}

/** À la déconnexion : le compte suivant ne doit rien voir. */
export function forgetAll() {
  localStorage.removeItem(CHOICES)
  save({})
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // Un autre onglet a changé la liste.
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function useWork(): { kind: Kind; current: Current }[] {
  useSyncExternalStore(subscribe, () => localStorage.getItem(KEY))
  const { quiz, exercise } = read<Work>(KEY)
  return [...(quiz ? [{ kind: 'quiz' as const, current: quiz }] : []), ...(exercise ? [{ kind: 'exercise' as const, current: exercise }] : [])]
}

/** Retient la page ouverte tant que le travail n'est pas fini. */
export function useKeepWork(kind: Kind, { path, search, detail }: Current, finished = false) {
  useEffect(() => {
    if (finished) forget(kind, path)
    else keep(kind, { path, search, detail })
  }, [kind, path, search, detail, finished])
}

interface Choices {
  attemptId: string
  chosen: Record<number, number[]>
}

/** Choix cochés sans être validés. Une seule série à la fois. */
export function readChoice(attemptId: string, number: number): number[] | undefined {
  const saved = read<Choices>(CHOICES)
  return saved.attemptId === attemptId ? saved.chosen?.[number] : undefined
}

export function keepChoice(attemptId: string, number: number, chosen: number[] | undefined) {
  const saved = read<Choices>(CHOICES)
  const others = saved.attemptId === attemptId ? saved.chosen : {}
  // JSON oublie un choix absent.
  localStorage.setItem(CHOICES, JSON.stringify({ attemptId, chosen: { ...others, [number]: chosen } }))
}
