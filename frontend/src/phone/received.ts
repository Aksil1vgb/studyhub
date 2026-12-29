import type { Change, SavedChange } from './bridge'
import type { Rows } from './rows'

/** Où l'ordinateur a rangé une note du téléphone, et sa version à l'arrivée. */
export interface PhoneNote {
  device_id: string
  note_id: string
  target_id: string
  version: number
}

/**
 * Changements que la copie ne contient pas encore. Les autres sont revenus avec elle, parfois modifiés depuis sur l'ordinateur.
 * Ils restent enregistrés : si une copie plus ancienne est choisie, ils servent à nouveau.
 */
export function stillHere(changes: SavedChange[], received: number, notes: PhoneNote[]): Change[] {
  // Le temps d'étude est un total par jour : la part déjà reçue est retirée à la lecture.
  const left = changes.filter((c) => c.number > received || c.table === 'study_time')
  return left.map((change) => {
    const note = change.table === 'course_note' && notes.find((n) => n.note_id === change.key && n.target_id === change.key)
    if (!note || !change.row) return change
    // Changée ici après l'envoi : c'est la version arrivée sur l'ordinateur qui sert de départ.
    const row = change.row as Rows['course_note']
    return { ...change, row: { ...row, base: Math.max(row.base ?? 0, note.version) } }
  })
}
