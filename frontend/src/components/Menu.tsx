import { Ellipsis } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { phone } from '../lib/phone'

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}

interface Props {
  label: string
  items: MenuItem[]
  /** Ces actions existent aussi sur le téléphone. Les autres se font sur l'ordinateur. */
  onPhone?: boolean
}

export function Menu({ onPhone = false, ...props }: Props) {
  return phone && !onPhone ? null : <OpenableMenu {...props} />
}

function OpenableMenu({ label, items }: Omit<Props, 'onPhone'>) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)')?.focus()
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  function navigate(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const enabled = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])]
      const step = event.key === 'ArrowDown' ? 1 : -1
      const index = enabled.indexOf(document.activeElement as HTMLButtonElement)
      enabled.at((index + step) % enabled.length)?.focus()
    }
  }

  return (
    <div ref={root} className="relative" onKeyDown={open ? navigate : undefined}>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="grid size-10 place-items-center rounded-md text-soft hover:bg-hover hover:text-ink"
      >
        <Ellipsis size={20} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-20 mt-1 min-w-48 rounded-lg border border-line bg-page p-1 shadow-lg">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false)
                trigger.current?.focus()
                item.onSelect()
              }}
              className={`block min-h-10 w-full rounded px-3 text-left hover:bg-hover disabled:opacity-40 ${item.danger ? 'text-danger' : ''}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
