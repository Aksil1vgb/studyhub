const DAY_MS = 86_400_000

/** Jours AAAA-MM-JJ, sans heure ni fuseau : un changement d'heure ne décale rien. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)

export const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10)

/** Lundi de la semaine de ce jour. */
export const monday = (day: string) => addDays(day, -((new Date(Date.parse(day)).getUTCDay() + 6) % 7))
