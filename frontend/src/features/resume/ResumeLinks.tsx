import { ListChecks, PenLine, X } from 'lucide-react'
import { Link } from 'react-router'
import { forget, type Current, type Kind } from './resume'

const kinds = {
  quiz: { label: 'Reprendre le QCM', Icon: ListChecks },
  exercise: { label: 'Reprendre l’exercice', Icon: PenLine },
}

/** Retour au QCM et à l'exercice en cours. Sur un petit écran, chacun tient sur une ligne. */
export function ResumeLinks({ work, className }: { work: { kind: Kind; current: Current }[]; className: string }) {
  if (!work.length) return null
  return (
    <section aria-label="En cours" className={className}>
      {work.map(({ kind, current }) => {
        const { label, Icon } = kinds[kind]
        return (
          <div key={kind} className="flex items-center max-md:h-11 max-md:border-b max-md:border-line md:rounded-md md:border md:border-primary md:bg-page">
            <Link to={{ pathname: current.path, search: current.search }} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 hover:underline md:py-2">
              <Icon size={19} aria-hidden className="shrink-0 text-primary md:hidden" />
              <span className="flex min-w-0 gap-x-2 md:flex-col">
                <span className="shrink-0 font-semibold text-primary md:text-sm">{label}</span>{' '}
                <span className="truncate text-sm text-soft max-md:self-center md:text-xs" title={current.detail}>
                  {current.detail}
                </span>
              </span>
            </Link>
            <button
              type="button"
              aria-label={`Ne plus proposer de ${label.toLowerCase()}`}
              title="Ne plus proposer"
              onClick={() => forget(kind)}
              className="grid size-11 shrink-0 place-items-center rounded-md text-soft hover:bg-hover hover:text-ink md:w-9"
            >
              <X size={17} aria-hidden />
            </button>
          </div>
        )
      })}
    </section>
  )
}
