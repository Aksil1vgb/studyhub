import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode, type WheelEvent } from 'react'
import { Page } from 'react-pdf'

/** Temps sans bouger la souris avant de cacher les boutons. */
const HIDE_AFTER = 2500
/** Silence de la molette qui sépare deux gestes. */
const WHEEL_PAUSE = 120

/** À appeler dans un clic : le navigateur refuse sinon. Sans plein écran, le diaporama remplit la fenêtre. */
export const enterFullscreen = () => document.documentElement.requestFullscreen?.().catch(() => undefined)

const leaveFullscreen = () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
}

interface Props {
  /** Hauteur divisée par largeur, page par page. */
  ratios: number[]
  /** Première page affichée, à partir de 0. */
  initialIndex: number
  onIndex: (index: number) => void
  onRatio: (index: number, ratio: number) => void
  onClose: () => void
}

/** Une page à la fois sur tout l'écran. À placer dans le <Document> de react-pdf, dont il reprend le PDF déjà ouvert. */
export function Slideshow({ ratios, initialIndex, onIndex, onRatio, onClose }: Props) {
  const [index, setIndex] = useState(initialIndex)
  const dialog = useRef<HTMLDialogElement>(null)
  const [screen, setScreen] = useState({ width: window.innerWidth, height: window.innerHeight })
  const [awake, setAwake] = useState(true)
  const timer = useRef(0)
  const close = useEffectEvent(onClose)
  const report = useEffectEvent(onIndex)
  useEffect(() => report(index), [index])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    // Sinon le premier bouton prend le focus, et Espace recule au lieu d'avancer.
    element.focus()
    const resize = () => setScreen({ width: window.innerWidth, height: window.innerHeight })
    // En plein écran, le navigateur garde la touche Échap pour lui : on suit sa sortie.
    const change = () => !document.fullscreenElement && close()
    window.addEventListener('resize', resize)
    document.addEventListener('fullscreenchange', change)
    return () => {
      window.removeEventListener('resize', resize)
      document.removeEventListener('fullscreenchange', change)
      // En développement, React relance cet effet sans retirer la fenêtre.
      queueMicrotask(() => !element.isConnected && leaveFullscreen())
    }
  }, [])

  const wake = () => {
    setAwake(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setAwake(false), HIDE_AFTER)
  }
  useEffect(() => {
    timer.current = window.setTimeout(() => setAwake(false), HIDE_AFTER)
    return () => clearTimeout(timer.current)
  }, [])

  const last = ratios.length - 1
  /** Pages entièrement dessinées, prêtes à être montrées. */
  const [drawn, setDrawn] = useState<ReadonlySet<number>>(new Set())
  const onDrawn = useCallback((page: number, done: boolean) => {
    setDrawn((old) => {
      if (old.has(page) === done) return old
      const next = new Set(old)
      if (done) next.add(page)
      else next.delete(page)
      return next
    })
  }, [])
  // La page précédente reste à l'écran tant que la nouvelle n'est pas dessinée : pas d'écran blanc.
  const [shown, setShown] = useState(initialIndex)
  if (shown !== index && drawn.has(index)) setShown(index)
  // La page demandée d'abord, ses voisines ensuite : changer de page est alors immédiat.
  const mounted = [...new Set([shown, index, ...(drawn.has(index) ? [index + 1, index - 1, index + 2] : [])])]

  // Depuis la page demandée en dernier : deux touches rapides avancent bien de deux pages.
  const show = (next: (index: number) => number) => setIndex((i) => Math.min(Math.max(next(i), 0), last))

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (event.key === 'Tab') return wake()
    // Espace et Entrée actionnent un bouton choisi au clavier.
    if (event.target instanceof HTMLButtonElement && (event.key === ' ' || event.key === 'Enter')) return
    const { key, shiftKey } = event
    if (target(key, shiftKey, 0, last) === undefined) return
    event.preventDefault()
    show((i) => target(key, shiftKey, i, last) ?? i)
  })
  // Sur la fenêtre : un bouton qui se désactive perd le focus, et le clavier doit continuer à marcher.
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  /** Une page par cran de molette, ou par geste sur un pavé tactile, qui envoie des dizaines d'événements. */
  const lastWheel = useRef(0)
  function onWheel({ deltaY, timeStamp, ctrlKey }: WheelEvent) {
    const pause = timeStamp - lastWheel.current
    lastWheel.current = timeStamp
    if (!ctrlKey && deltaY !== 0 && pause > WHEEL_PAUSE) show((i) => i + Math.sign(deltaY))
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Diaporama"
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onMouseMove={wake}
      onWheel={onWheel}
      className={`m-0 h-dvh max-h-none w-dvw max-w-none overflow-hidden border-0 bg-black p-0 text-white outline-none ${awake ? '' : 'cursor-none'}`}
    >
      {/* Un clic avance, comme dans un logiciel de présentation. Sans sélection de texte : un double clic doit avancer de deux pages.
          « pointerup » et non « click » : le navigateur oublie un clic quand la page pressée disparaît avant qu'il soit fini. */}
      <div className="absolute inset-0 select-none [&_.textLayer_span]:cursor-[inherit]" onPointerUp={({ button }) => button === 0 && show((i) => i + 1)}>
        {mounted.map((i) => {
          const ratio = ratios[i]
          if (ratio === undefined) return null
          return (
            <SlidePage
              key={i}
              index={i}
              width={Math.floor(Math.min(screen.width, screen.height / ratio))}
              ratio={ratio}
              visible={i === shown}
              onRatio={onRatio}
              onDrawn={onDrawn}
            />
          )
        })}
      </div>
      <div
        role="toolbar"
        aria-label="Diaporama"
        className={`absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg bg-black/80 px-2 py-1 transition-opacity focus-within:opacity-100 ${awake ? '' : 'opacity-0'}`}
      >
        <SlideButton label="Page précédente" disabled={index === 0} onClick={() => show((i) => i - 1)}>
          <ChevronLeft size={22} aria-hidden />
        </SlideButton>
        <p role="status" className="px-2 whitespace-nowrap tabular-nums">
          <span className="sr-only">Page </span>
          {index + 1} sur {ratios.length}
        </p>
        <SlideButton label="Page suivante" disabled={index === last} onClick={() => show((i) => i + 1)}>
          <ChevronRight size={22} aria-hidden />
        </SlideButton>
        <SlideButton label="Quitter le diaporama" onClick={onClose}>
          <X size={22} aria-hidden />
        </SlideButton>
      </div>
    </dialog>
  )
}

interface SlidePageProps {
  index: number
  width: number
  ratio: number
  visible: boolean
  onRatio: Props['onRatio']
  onDrawn: (index: number, done: boolean) => void
}

function SlidePage({ index, width, ratio, visible, onRatio, onDrawn }: SlidePageProps) {
  useEffect(() => () => onDrawn(index, false), [index, onDrawn])
  return (
    <div className={`absolute inset-0 grid place-items-center ${visible ? '' : 'invisible'}`}>
      <div style={{ width, height: width * ratio }} className="bg-white">
        <Page
          pageNumber={index + 1}
          width={width}
          devicePixelRatio={Math.min(window.devicePixelRatio, 2)}
          renderAnnotationLayer={false}
          loading=""
          error={<p className="p-6 text-[#17213a]">Cette page ne peut pas être affichée.</p>}
          onLoadSuccess={({ originalWidth, originalHeight }) => onRatio(index, originalHeight / originalWidth)}
          onRenderSuccess={() => onDrawn(index, true)}
          // Une page illisible se montre aussi, avec son message.
          onLoadError={() => onDrawn(index, true)}
          onRenderError={() => onDrawn(index, true)}
        />
      </div>
    </div>
  )
}

/** Page demandée par une touche, ou rien. Une télécommande de présentation envoie Page suivante et Page précédente. */
export function target(key: string, shift: boolean, index: number, last: number): number | undefined {
  if (key === ' ') return index + (shift ? -1 : 1)
  if (['ArrowRight', 'ArrowDown', 'PageDown', 'Enter'].includes(key)) return index + 1
  if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key)) return index - 1
  if (key === 'Home') return 0
  if (key === 'End') return last
}

function SlideButton({ label, children, ...props }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} className="grid size-11 place-items-center rounded-md hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40" {...props}>
      {children}
    </button>
  )
}
