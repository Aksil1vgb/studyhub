/** Changement fait sur le téléphone. `row` nul : ligne supprimée. */
export interface Change {
  table: string
  key: string
  row: object | null
}

/** Fonctions données à la page par l'application Android, voir `android/src`. */
interface Bridge {
  /** Tous les changements enregistrés, en JSON. Nul si la lecture échoue. */
  changes(): string | null
  /** Faux si rien n'a été enregistré. */
  save(changes: string): boolean
  forget(table: string, key: string): void
  /** Ouvre le choix du fichier de sauvegarde. L'avancement arrive par l'événement `import`. */
  choose(): void
}

declare global {
  interface Window {
    StudyHubAndroid?: Bridge
  }
}

/** Avancement d'un import. À la fin, l'application recharge la page elle-même. */
export interface ImportState {
  /** Entre 0 et 100, nul une fois arrêté. */
  percent: number | null
  /** Cause de l'échec. */
  error: string | null
}

export function bridge(): Bridge {
  if (!window.StudyHubAndroid) throw new Error('Cette version de StudyHub ne marche que dans l’application Android.')
  return window.StudyHubAndroid
}

export function onImport(listener: (state: ImportState) => void): () => void {
  const receive = (event: Event) => listener((event as CustomEvent<ImportState>).detail)
  window.addEventListener('import', receive)
  return () => window.removeEventListener('import', receive)
}
