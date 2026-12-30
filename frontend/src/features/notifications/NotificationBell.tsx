import { Bell, FileText, Gauge, GalleryVerticalEnd, ListChecks, MessagesSquare, NotebookText, PencilLine, Shapes, Smartphone, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { errorMessage } from '../../lib/api'
import { count, sinceDay } from '../../lib/format'
import { phone } from '../../lib/phone'
import type { Notification } from '../../lib/types'
import { useClearNotifications, useMarkRead, useNotifications } from './notifications'

const icons: Record<Notification['kind'], LucideIcon> = {
  DOCUMENT: FileText,
  SUMMARY: NotebookText,
  FLASHCARDS: GalleryVerticalEnd,
  QUIZ: ListChecks,
  EXERCISES: PencilLine,
  VISUALS: Shapes,
  ANSWER: MessagesSquare,
  MODELS: Gauge,
  SYNC: Smartphone,
}

/** Cloche en haut à droite. Le téléphone ne rédige et n'analyse rien : il n'en a pas. */
export function NotificationBell() {
  return phone ? null : <OpenableBell />
}

function OpenableBell() {
  const query = useNotifications()
  const markRead = useMarkRead()
  /** Celles qui étaient à voir à l'ouverture : elles restent signalées tant que la liste est ouverte. */
  const [fresh, setFresh] = useState<ReadonlySet<string> | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const notifications = query.data ?? []
  const unread = notifications.filter((n) => !n.read)
  const open = fresh !== null

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setFresh(null)
    }
    // Sur le document : après « Tout effacer », le bouton disparaît et le focus quitte la liste.
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setFresh(null)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeWithEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeWithEscape)
    }
  }, [open])

  function toggle() {
    if (open) return setFresh(null)
    setFresh(new Set(unread.map((n) => n.id)))
    if (unread[0]) markRead.mutate(unread[0].createdAt)
  }

  return (
    <div ref={root} className="relative ml-auto shrink-0">
      <button
        ref={trigger}
        type="button"
        title="Notifications"
        aria-label={unread.length ? `Notifications, ${unread.length} à voir` : 'Notifications'}
        aria-expanded={open}
        onClick={toggle}
        className="relative grid size-10 place-items-center rounded-md text-soft hover:bg-hover hover:text-ink"
      >
        <Bell size={21} aria-hidden />
        {unread.length > 0 && (
          <span aria-hidden className="absolute top-0.5 right-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-danger px-1 text-xs font-semibold text-page">
            {unread.length}
          </span>
        )}
      </button>
      <p role="status" className="sr-only">
        {unread.length > 0 && !open && `${count(unread.length, 'notification')} à voir. ${unread[0]?.title}`}
      </p>
      {open && (
        <section
          aria-label="Notifications"
          className="absolute top-full right-0 z-30 mt-1 flex max-h-[min(34rem,75dvh)] w-[min(24rem,calc(100vw-1.5rem))] flex-col rounded-lg border border-line bg-page shadow-lg"
        >
          <Content query={query} notifications={notifications} fresh={fresh} close={() => setFresh(null)} />
        </section>
      )}
    </div>
  )
}

interface ContentProps {
  query: ReturnType<typeof useNotifications>
  notifications: Notification[]
  fresh: ReadonlySet<string>
  close: () => void
}

function Content({ query, notifications, fresh, close }: ContentProps) {
  const clear = useClearNotifications()
  const latest = notifications[0]
  return (
    <>
      <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-1 pr-1 pl-4">
        <h2 className="font-semibold">Notifications</h2>
        {latest && (
          <Button variant="quiet" disabled={clear.isPending} onClick={() => clear.mutate(latest.createdAt)}>
            Tout effacer
          </Button>
        )}
      </div>
      {(clear.isError || (query.isError && !query.data)) && (
        <p role="alert" className="px-4 py-3 text-danger">
          {errorMessage(clear.error ?? query.error)}
        </p>
      )}
      {query.isPending && <p className="px-4 py-6 text-soft">Chargement…</p>}
      {query.data && !latest && (
        <p className="px-4 py-6 text-soft">Rien pour l’instant. Tu verras ici quand un document est lu, un QCM prêt ou ton téléphone synchronisé.</p>
      )}
      <ul className="overflow-y-auto overscroll-contain">
        {notifications.map((notification) => (
          <Item key={notification.id} notification={notification} fresh={fresh.has(notification.id) || !notification.read} close={close} />
        ))}
      </ul>
    </>
  )
}

function Item({ notification, fresh, close }: { notification: Notification; fresh: boolean; close: () => void }) {
  const { kind, failed, title, detail, link, courseTitle, createdAt } = notification
  const Icon = failed ? TriangleAlert : icons[kind]
  return (
    <li className="border-b border-line last:border-0">
      <Link to={link} onClick={close} className={`flex gap-3 px-4 py-3 -outline-offset-2 hover:bg-hover ${fresh ? 'bg-panel' : ''}`}>
        <Icon size={19} aria-hidden className={`mt-0.5 shrink-0 ${failed ? 'text-danger' : 'text-primary'}`} />
        <span className="min-w-0 flex-1 wrap-anywhere">
          <span className={`block ${fresh ? 'font-semibold' : ''}`}>
            {fresh && <span className="sr-only">Nouveau : </span>}
            {title}
          </span>
          {courseTitle && <span className="block text-sm">{courseTitle}</span>}
          {detail && <span className="block text-sm text-soft">{detail}</span>}
          <time dateTime={createdAt} className="block text-sm text-soft">
            {sinceDay(createdAt)}
          </time>
        </span>
        {fresh && <span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-danger" />}
      </Link>
    </li>
  )
}
