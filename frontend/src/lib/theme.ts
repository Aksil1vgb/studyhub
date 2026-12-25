export type ThemeChoice = 'system' | 'light' | 'dark'

const KEY = 'studyhub-theme'
const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)')

export function readTheme(): ThemeChoice {
  const value = localStorage.getItem(KEY)
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function applyTheme(choice: ThemeChoice): void {
  if (choice === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, choice)
  render()
}

function render(): void {
  const choice = readTheme()
  const dark = choice === 'dark' || (choice === 'system' && systemDark().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

/** Suit les changements du thème de Windows tant que le choix est « système ». */
export function followSystemTheme(): void {
  systemDark().addEventListener('change', render)
}
