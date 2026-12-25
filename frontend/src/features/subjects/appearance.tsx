import {
  Atom, BookOpen, Briefcase, Calculator, Code, Cpu, Database, Dna, FlaskConical, Globe, HeartPulse, Landmark,
  Languages, Music, Network, Palette, PenLine, Scale, Shield, Sigma, type LucideIcon,
} from 'lucide-react'

export const COLORS: Record<string, string> = {
  bleu: 'Bleu', indigo: 'Indigo', violet: 'Violet', rose: 'Rose', rouge: 'Rouge',
  orange: 'Orange', jaune: 'Jaune', vert: 'Vert', turquoise: 'Turquoise', gris: 'Gris',
}

export const ICONS: Record<string, { label: string; Icon: LucideIcon }> = {
  'book-open': { label: 'Livre', Icon: BookOpen },
  'pen-line': { label: 'Stylo', Icon: PenLine },
  calculator: { label: 'Calculatrice', Icon: Calculator },
  sigma: { label: 'Somme', Icon: Sigma },
  code: { label: 'Code', Icon: Code },
  cpu: { label: 'Processeur', Icon: Cpu },
  network: { label: 'Réseau', Icon: Network },
  database: { label: 'Base de données', Icon: Database },
  shield: { label: 'Bouclier', Icon: Shield },
  atom: { label: 'Atome', Icon: Atom },
  'flask-conical': { label: 'Fiole', Icon: FlaskConical },
  dna: { label: 'ADN', Icon: Dna },
  'heart-pulse': { label: 'Santé', Icon: HeartPulse },
  globe: { label: 'Globe', Icon: Globe },
  languages: { label: 'Langues', Icon: Languages },
  landmark: { label: 'Monument', Icon: Landmark },
  scale: { label: 'Balance', Icon: Scale },
  briefcase: { label: 'Mallette', Icon: Briefcase },
  palette: { label: 'Palette', Icon: Palette },
  music: { label: 'Musique', Icon: Music },
}

export function colorValue(color: string): string {
  return `var(--${color in COLORS ? color : 'gris'})`
}

export function SubjectIcon({ icon, color, size = 22 }: { icon: string; color: string; size?: number }) {
  const { Icon } = ICONS[icon] ?? { Icon: BookOpen }
  return <Icon size={size} aria-hidden className="shrink-0" style={{ color: colorValue(color) }} />
}
