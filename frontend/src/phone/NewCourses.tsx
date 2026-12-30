import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { Button } from '../components/Button'
import { onCourses } from './bridge'

/** Pages où rien n'est en train d'être écrit : elles peuvent se recharger seules. */
const calm = /^\/(matieres.*|cours|examens|statistiques|parametres)?$/
/** Une note quittée à l'instant s'enregistre encore. */
const SAVE_MILLIS = 500

/** Recharge la page après une synchronisation, sans interrompre une réponse, une note ou une révision. */
export function NewCourses() {
  const { pathname } = useLocation()
  const [arrived, setArrived] = useState(false)
  useEffect(() => onCourses(() => setArrived(true)), [])
  const now = arrived && calm.test(pathname)
  useEffect(() => {
    if (!now) return
    const timer = setTimeout(() => window.location.reload(), SAVE_MILLIS)
    return () => clearTimeout(timer)
  }, [now])
  if (!arrived || now) return null
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 bg-panel px-4 py-3">
      <p>Tes cours viennent d’être mis à jour.</p>
      <Button onClick={() => window.location.reload()}>Afficher</Button>
    </div>
  )
}
