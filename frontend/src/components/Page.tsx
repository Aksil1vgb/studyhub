import { useEffect, type ReactNode } from 'react'
import { errorMessage } from '../lib/api'
import { NotificationBell } from '../features/notifications/NotificationBell'
import { Button } from './Button'
import { HistoryArrows } from './HistoryArrows'

interface PageProps {
  title: string
  /** Contenu affiché au-dessus du titre, par exemple un lien vers la page parente. */
  above?: ReactNode
  heading?: ReactNode
  actions?: ReactNode
  children: ReactNode
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = `${title} | StudyHub`
  }, [title])
}

export function Page({ title, above, heading, actions, children }: PageProps) {
  useDocumentTitle(title)
  return (
    <div className="mx-auto max-w-5xl px-5 pt-3 pb-8 sm:px-10 sm:pb-10">
      <div className="mb-2 flex items-center justify-between">
        <HistoryArrows />
        <NotificationBell />
      </div>
      {above}
      <header className="mb-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        {heading ?? <h1 className="text-3xl font-semibold text-balance">{title}</h1>}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  )
}

export function Loading() {
  return (
    <p role="status" className="p-10 text-soft">
      Chargement…
    </p>
  )
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="space-y-4 p-10">
      <p>{errorMessage(error)}</p>
      <Button onClick={retry}>Réessayer</Button>
    </div>
  )
}

export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="max-w-xl space-y-4 py-6">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="text-soft">{children}</p>
      {action}
    </div>
  )
}
