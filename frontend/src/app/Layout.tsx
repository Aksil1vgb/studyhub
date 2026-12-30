import { ChartNoAxesColumn, FileText, GalleryVerticalEnd, House, Library, LogOut, MessagesSquare, Settings, Timer } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, type CSSProperties } from 'react'
import { NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router'
import { useSignOut } from '../features/auth/auth'
import { ResumeLinks } from '../features/resume/ResumeLinks'
import { useWork } from '../features/resume/resume'
import { phone } from '../lib/phone'

const NewCourses = lazy(() => import('../phone/NewCourses').then((m) => ({ default: m.NewCourses })))

const pages = [
  { to: '/', label: 'Tableau de bord', short: 'Accueil', Icon: House },
  { to: '/matieres', label: 'Mes matières', short: 'Matières', Icon: Library },
  { to: '/cours', label: 'Mes cours', short: 'Cours', Icon: FileText },
  { to: '/revisions', label: 'Révisions du jour', short: 'Réviser', Icon: GalleryVerticalEnd },
  { to: '/examens', label: 'Examens blancs', short: 'Examens', Icon: Timer },
  { to: '/assistant', label: 'Assistant IA', short: 'Assistant', Icon: MessagesSquare, computer: true },
  { to: '/statistiques', label: 'Statistiques', short: 'Suivi', Icon: ChartNoAxesColumn },
  { to: '/parametres', label: 'Paramètres', short: 'Réglages', Icon: Settings },
].filter((page) => !(phone && page.computer))

const item = 'flex min-h-11 items-center justify-center gap-3 rounded-md px-3 hover:bg-hover max-md:min-w-[3.1rem] max-md:flex-1 max-md:flex-col max-md:gap-0.5 max-md:px-0 max-md:text-xs md:justify-start'

export function Layout({ username }: { username: string }) {
  const signOut = useSignOut()
  const nav = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  // La page ouverte n'est pas à reprendre.
  const work = useWork().filter(({ current }) => current.path !== pathname)
  // Sur un petit écran, la navigation défile : la page ouverte reste visible.
  useEffect(() => void nav.current?.querySelector('[aria-current]')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }), [pathname])
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a href="#contenu" className="sr-only z-30 rounded-md bg-primary p-3 text-on-primary focus:not-sr-only focus:absolute focus:top-2 focus:left-2">
        Aller au contenu
      </a>
      <aside className="top-0 flex bg-panel max-md:items-center max-md:px-1 md:sticky md:h-dvh md:flex-col md:overflow-y-auto md:px-3 md:py-6">
        <p className="mb-6 px-3 text-xl font-semibold max-md:sr-only">StudyHub</p>
        <nav ref={nav} aria-label="Navigation principale" className="flex min-w-0 flex-1 py-1.5 max-md:overflow-x-auto md:gap-1 md:flex-col md:py-0">
          {pages.map(({ to, label, short, Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => `${item} ${isActive ? 'bg-hover font-semibold text-primary' : ''}`}>
              <Icon size={19} aria-hidden />
              <span className="max-md:hidden">{label}</span>
              <span className="md:hidden">{short}</span>
            </NavLink>
          ))}
        </nav>
        <ResumeLinks work={work} className="mb-3 space-y-2 max-md:hidden" />
        {!phone && (
          <button
            type="button"
            onClick={() => signOut.mutate()}
            disabled={signOut.isPending}
            aria-label={`Se déconnecter (${username})`}
            className="flex min-h-11 items-center gap-3 rounded-md px-3 text-soft max-md:px-2 hover:bg-hover hover:text-ink"
          >
            <LogOut size={19} aria-hidden />
            <span className="max-md:hidden">Se déconnecter</span>
          </button>
        )}
      </aside>
      {/* Le lecteur de documents remplit l'écran : il retire la hauteur de ces lignes. */}
      <main id="contenu" tabIndex={-1} className="min-w-0 outline-none" style={{ '--reprise': `${work.length * 2.75}rem` } as CSSProperties}>
        <ResumeLinks work={work} className="bg-panel md:hidden" />
        {phone && (
          <Suspense>
            <NewCourses />
          </Suspense>
        )}
        <Outlet />
      </main>
      <ScrollRestoration />
    </div>
  )
}
