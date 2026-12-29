import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { Button } from './Button'

/** Flèches de l'historique : la fenêtre ouverte par l'icône n'a pas celles du navigateur. */
export function HistoryArrows({ className = '' }: { className?: string }) {
  const navigate = useNavigate()
  // Relit l'historique à chaque changement de page.
  useLocation()
  // Un navigateur sans cette fonction laisse les deux flèches actives : sans page à ouvrir, elles ne font rien.
  const { canGoBack = true, canGoForward = true } = (window as { navigation?: { canGoBack: boolean; canGoForward: boolean } }).navigation ?? {}
  return (
    <div className={`-ml-2 flex shrink-0 ${className}`}>
      <Button variant="quiet" className="w-10 px-0!" aria-label="Revenir en arrière" title="Revenir en arrière" disabled={!canGoBack} onClick={() => void navigate(-1)}>
        <ChevronLeft size={22} aria-hidden />
      </Button>
      <Button variant="quiet" className="w-10 px-0!" aria-label="Aller en avant" title="Aller en avant" disabled={!canGoForward} onClick={() => void navigate(1)}>
        <ChevronRight size={22} aria-hidden />
      </Button>
    </div>
  )
}
