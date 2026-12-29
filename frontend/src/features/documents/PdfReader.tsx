import { ChevronDown, ChevronUp, Presentation, ZoomIn, ZoomOut } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'
import { phone } from '../../lib/phone'
import { enterFullscreen, Slideshow } from './Slideshow'

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

// Servis par l'application, voir scripts/copier-pdfjs.mjs. Constante : un nouvel objet rechargerait le PDF.
const options = {
  cMapUrl: '/pdfjs/cmaps/',
  iccUrl: '/pdfjs/iccs/',
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]
const GAP = 12
const MAX_FIT_WIDTH = 960

interface Props {
  url: string
  initialPage: number
  onPage: (page: number) => void
  /** Page demandée de l'extérieur. Un nouvel objet y retourne, même si le numéro est le même. */
  target?: { page: number } | null
}

/** Lecture continue. Seules les pages proches de l'écran sont dessinées, pour rester fluide sur un long cours. */
export default function PdfReader({ url, initialPage, onPage, target }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  // Endroit lu : page (à partir de 0) et fraction de cette page. Conservé quand la taille d'affichage change.
  const position = useRef({ page: initialPage - 1, fraction: 0 })
  const [available, setAvailable] = useState(0)
  const [zoom, setZoom] = useState(1)
  /** Hauteur divisée par largeur, page par page. Une page pas encore lue reprend le format de la première. */
  const [ratios, setRatios] = useState<number[]>([])
  // react-pdf insère les pages un peu après le chargement : on attend qu'elles existent pour s'y placer.
  const [list, setList] = useState<HTMLElement | null>(null)
  const [slideshow, setSlideshow] = useState(false)
  /** Page du diaporama, à partir de 0. */
  const slide = useRef(0)
  const [visible, setVisible] = useState({ first: 0, last: 0, current: 0 })

  const count = ratios.length
  const width = Math.floor(Math.min(available, MAX_FIT_WIDTH) * zoom)
  const slots = () => [...(scroller.current?.querySelectorAll<HTMLElement>('[data-page]') ?? [])]

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth - 2 * GAP))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const update = useCallback(() => {
    const element = scroller.current
    const pages = slots()
    if (!element || pages.length === 0) return
    const tops = pages.map((p) => p.offsetTop)
    const current = pageAt(tops, element.scrollTop + element.clientHeight / 3)
    const top = pageAt(tops, element.scrollTop)
    const page = pages[top]
    if (page) position.current = { page: top, fraction: (element.scrollTop - page.offsetTop) / page.offsetHeight }
    onPage(current + 1)
    const next = { first: top - 1, last: pageAt(tops, element.scrollTop + element.clientHeight) + 1, current }
    setVisible((old) => (old.first === next.first && old.last === next.last && old.current === next.current ? old : next))
  }, [onPage])

  // Reprend la lecture au même endroit après l'ouverture, un zoom ou un changement de largeur.
  useLayoutEffect(() => {
    const element = scroller.current
    const page = slots()[position.current.page]
    if (!list || !count || !element || !page || width <= 0) return
    element.scrollTop = page.offsetTop + position.current.fraction * page.offsetHeight
    update()
  }, [list, count, width, update])

  function goTo(index: number) {
    const page = slots()[Math.min(Math.max(index, 0), ratios.length - 1)]
    if (page && scroller.current) scroller.current.scrollTop = page.offsetTop - GAP / 2
  }

  useEffect(() => {
    const page = target && slots()[target.page - 1]
    if (page && scroller.current) scroller.current.scrollTop = page.offsetTop - GAP / 2
  }, [target])

  const setRatio = (index: number, real: number) =>
    setRatios((list) => (Math.abs(real - (list[index] ?? real)) > 0.001 ? list.map((r, i) => (i === index ? real : r)) : list))

  async function startSlideshow() {
    slide.current = visible.current
    await enterFullscreen()
    setSlideshow(true)
  }

  /** La lecture continue à la page où le diaporama s'est arrêté, même si la largeur change en quittant le plein écran. */
  function closeSlideshow() {
    position.current = { page: slide.current, fraction: 0 }
    goTo(slide.current)
    setSlideshow(false)
  }

  const changeZoom = (step: 1 | -1) => setZoom((z) => ZOOMS[ZOOMS.indexOf(z) + step] ?? z)

  return (
    <>
      {ratios.length > 0 && (
        <div role="toolbar" aria-label="Lecture du PDF" className="flex items-center justify-center gap-1 border-b border-line px-2 py-1">
          <ToolButton label="Page précédente" disabled={visible.current === 0} onClick={() => goTo(visible.current - 1)}>
            <ChevronUp size={19} aria-hidden />
          </ToolButton>
          <ToolButton label="Page suivante" disabled={visible.current === ratios.length - 1} onClick={() => goTo(visible.current + 1)}>
            <ChevronDown size={19} aria-hidden />
          </ToolButton>
          <PageInput current={visible.current + 1} total={ratios.length} onChange={(page) => goTo(page - 1)} />
          <span className="mx-2 h-5 w-px bg-line" />
          <ToolButton label="Réduire" disabled={zoom === ZOOMS[0]} onClick={() => changeZoom(-1)}>
            <ZoomOut size={19} aria-hidden />
          </ToolButton>
          <span className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)} %</span>
          <ToolButton label="Agrandir" disabled={zoom === ZOOMS.at(-1)} onClick={() => changeZoom(1)}>
            <ZoomIn size={19} aria-hidden />
          </ToolButton>
          <span className="mx-2 hidden h-5 w-px bg-line sm:block" />
          <ToolButton label="Diaporama en plein écran" onClick={() => void startSlideshow()}>
            <Presentation size={19} aria-hidden />
            <span className="hidden sm:inline">Diaporama</span>
          </ToolButton>
        </div>
      )}
      <div
        ref={scroller}
        onScroll={update}
        tabIndex={0}
        role="region"
        aria-label="Pages du document"
        className="relative min-h-0 flex-1 overflow-auto bg-panel"
      >
        <Document
          file={url}
          options={options}
          // Sinon chaque page qui s'ouvre cache tout le lecteur pendant 0,3 s, et `loading` et `error` ne servent pas.
          suspense={false}
          loading={<p className="p-10 text-soft">Ouverture du PDF…</p>}
          error={
            <p role="alert" className="max-w-prose p-6 sm:p-10">
              {phone ? 'Ce PDF ne peut pas être affiché sur le téléphone.' : 'Ce PDF ne peut pas être affiché ici. Essaie de l’ouvrir dans un onglet, ou télécharge l’original depuis le menu.'}
            </p>
          }
          externalLinkTarget="_blank"
          externalLinkRel="noreferrer"
          onItemClick={({ pageNumber }) => goTo(pageNumber - 1)}
          onLoadSuccess={async (pdf) => {
            const { width: w, height: h } = (await pdf.getPage(1)).getViewport({ scale: 1 })
            position.current.page = Math.min(position.current.page, pdf.numPages - 1)
            setRatios(Array<number>(pdf.numPages).fill(h / w))
          }}
          className="mx-auto w-max px-3"
        >
          <div ref={setList}>
            {ratios.map((ratio, index) => (
              <div key={index} data-page={index + 1} style={{ width, height: width * ratio, marginBlock: GAP }} className="bg-white shadow-sm">
                {index >= visible.first && index <= visible.last && width > 0 && (
                  <Page
                    pageNumber={index + 1}
                    width={width}
                    devicePixelRatio={Math.min(window.devicePixelRatio, 2)}
                    loading=""
                    error={<p className="p-6 text-[#17213a]">Cette page ne peut pas être affichée.</p>}
                    onLoadSuccess={({ originalWidth, originalHeight }) => setRatio(index, originalHeight / originalWidth)}
                  />
                )}
              </div>
            ))}
          </div>
          {slideshow && (
            <Slideshow
              ratios={ratios}
              initialIndex={visible.current}
              onIndex={(index) => {
                slide.current = index
                onPage(index + 1)
              }}
              onRatio={setRatio}
              onClose={closeSlideshow}
            />
          )}
        </Document>
      </div>
    </>
  )
}

/** Index de la dernière page qui commence avant `offset`. `tops` est croissant. */
function pageAt(tops: number[], offset: number): number {
  return Math.max(0, tops.findLastIndex((top) => top <= offset))
}

function ToolButton({ label, children, ...props }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-md px-2 text-sm text-soft hover:bg-hover hover:text-ink disabled:opacity-40"
      {...props}
    >
      {children}
    </button>
  )
}

function PageInput({ current, total, onChange }: { current: number; total: number; onChange: (page: number) => void }) {
  // Nul tant que rien n'est tapé : le champ suit alors la page affichée.
  const [text, setText] = useState<string | null>(null)
  return (
    <form
      className="flex items-center gap-1.5 text-sm tabular-nums"
      onSubmit={(event) => {
        event.preventDefault()
        const page = Number.parseInt(text ?? '', 10)
        if (page) onChange(page)
        setText(null)
      }}
    >
      <input
        aria-label="Page"
        inputMode="numeric"
        value={text ?? current}
        onBlur={() => setText(null)}
        onChange={(event) => setText(event.target.value)}
        onFocus={(event) => event.target.select()}
        className="h-8 w-12 rounded border border-field bg-page text-center"
      />
      sur {total}
    </form>
  )
}
