export function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n.toLocaleString('fr-FR')} ${n < 2 ? singular : plural}`
}

/** Prépare un texte pour une recherche sans tenir compte des accents ni des majuscules. */
export function searchable(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

export function fileSize(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3)).toLocaleString('fr-FR')} ko`
  const [value, unit] = bytes < 1e9 ? [bytes / 1e6, 'Mo'] : [bytes / 1e9, 'Go']
  return `${decimal(value)} ${unit}`
}

/** Avec un chiffre après la virgule au plus. */
export function decimal(value: number): string {
  return value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
}

/** Par exemple « aujourd’hui à 15:02 », « hier à 09:30 » ou « 24 déc. à 18:10 ». */
export function sinceDay(iso: string, now = new Date()): string {
  const date = new Date(iso)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const day =
    localDay(date) === localDay(now)
      ? 'aujourd’hui'
      : localDay(date) === localDay(yesterday)
        ? 'hier'
        : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
  return `${day} à ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
}

/** Jour au format AAAA-MM-JJ, par exemple « 3 mars 2027 ». */
export function longDay(day: string): string {
  return new Date(`${day}T12:00`).toLocaleDateString('fr-FR', { dateStyle: 'long' })
}

export function pageRange({ pageStart, pageEnd }: { pageStart: number; pageEnd: number }): string {
  return pageStart === pageEnd ? `page ${pageStart}` : `pages ${pageStart} à ${pageEnd}`
}

/** Jour du calendrier de l'utilisateur, au format AAAA-MM-JJ. */
export function localDay(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** Par exemple « 35 min » ou « 2 h 05 ». */
export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  if (minutes === 0) return seconds > 0 ? '< 1 min' : '0 min'
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`
}
