/**
 * Vrai dans l'application Android, construite avec `npm run build:phone`.
 * L'ordinateur est alors éteint ou loin : `src/phone/` répond à la place du serveur, et l'interface
 * cache ce qui se fait seulement sur l'ordinateur (organiser, importer, rédiger avec l'IA).
 */
export const phone = import.meta.env.VITE_PHONE === '1'
