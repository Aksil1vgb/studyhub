import { ArrowLeft, Check } from 'lucide-react'
import { useCallback, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Button } from '../../components/Button'
import { HistoryArrows } from '../../components/HistoryArrows'
import { FormDialog } from '../../components/Dialog'
import { Menu } from '../../components/Menu'
import { LoadError, Loading, useDocumentTitle } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { dateTime } from '../../lib/format'
import type { AnalysisDetails, CourseDocument } from '../../lib/types'
import { useStudyTime } from '../activity/activity'
import { DocumentView } from '../documents/DocumentView'
import { download, isText, useDocument } from '../documents/documents'
import { NotificationBell } from '../notifications/NotificationBell'
import { isWaiting, progressText, summary, useAnalysis, useAnalysisAction } from './analysis'
import { ItemsTab } from './ItemsTab'
import { OutlineTab } from './OutlineTab'
import { TextTab } from './TextTab'

export default function AnalysisPage() {
  const { documentId = '' } = useParams()
  const document = useDocument(documentId)
  const analysis = useAnalysis(documentId)
  const failed = [document, analysis].find((query) => query.isError)
  if (failed) return <LoadError error={failed.error} retry={() => void failed.refetch()} />
  if (!document.data || !analysis.data) return <Loading />
  return <Review key={documentId} document={document.data} details={analysis.data} />
}

function Review({ document, details }: { document: CourseDocument; details: AnalysisDetails }) {
  const { analysis } = details
  useDocumentTitle(`Analyse de ${document.title}`)
  useStudyTime(document.courseId)
  const ready = analysis.state === 'TO_REVIEW' || analysis.state === 'VALIDATED'
  return (
    <div className="flex h-[calc(100dvh-3.5rem-var(--reprise,0px))] flex-col md:h-dvh">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2 sm:px-5">
        <HistoryArrows />
        <div className="min-w-0 flex-1 basis-64">
          <Link to={`/documents/${document.id}`} className="flex items-center gap-1.5 text-sm text-soft underline-offset-4 hover:underline">
            <ArrowLeft size={15} aria-hidden className="shrink-0" /> Retour au document
          </Link>
          <h1 className="truncate text-lg font-semibold">{document.title}</h1>
          {ready && <p className="text-sm text-soft">{summary(details)}</p>}
        </div>
        {ready && <Validation details={details} />}
        {!isWaiting(analysis) && <RestartMenu documentId={document.id} />}
        <NotificationBell />
      </header>
      {ready ? (
        <Workspace document={document} details={details} />
      ) : analysis.state === 'FAILED' ? (
        <div role="alert" className="max-w-prose space-y-4 p-6 sm:p-10">
          <p>{analysis.error}</p>
          <Button onClick={() => download(document.id)}>Télécharger l’original</Button>
        </div>
      ) : (
        <div role="status" className="max-w-prose space-y-2 p-6 sm:p-10">
          <p className="font-medium">{progressText(analysis)}</p>
          <p className="text-soft">
            Tu peux quitter cette page : la lecture continue. Une page scannée demande quelques secondes, le reste est presque immédiat.
          </p>
        </div>
      )}
    </div>
  )
}

function Validation({ details: { analysis, items } }: { details: AnalysisDetails }) {
  const validate = useAnalysisAction(analysis.documentId, 'validate')
  const pending = items.filter((item) => item.status === 'PROPOSED').length
  const validated = analysis.state === 'VALIDATED'
  return (
    <div className="flex flex-wrap items-center gap-3">
      {validate.isError && (
        <p role="alert" className="text-danger">
          {errorMessage(validate.error)}
        </p>
      )}
      {validated && analysis.validatedAt && (
        <p className="flex items-center gap-1.5 text-sm text-soft">
          <Check size={16} aria-hidden /> Validé le {dateTime(analysis.validatedAt)}
        </p>
      )}
      {(!validated || pending > 0) && (
        <Button variant="primary" disabled={validate.isPending} onClick={() => validate.mutate(undefined)}>
          {validated ? 'Valider les nouveaux passages' : 'Valider ce document'}
        </Button>
      )}
    </div>
  )
}

function RestartMenu({ documentId }: { documentId: string }) {
  const [asking, setAsking] = useState(false)
  const restart = useAnalysisAction(documentId, 'restart')
  return (
    <>
      <Menu label="Actions sur l’analyse" items={[{ label: 'Recommencer l’analyse', onSelect: () => setAsking(true) }]} />
      {asking && (
        <FormDialog
          title="Recommencer l’analyse ?"
          submitLabel="Recommencer"
          danger
          pending={restart.isPending}
          error={restart.error}
          onClose={() => setAsking(false)}
          onSubmit={() => restart.mutate(undefined, { onSuccess: () => setAsking(false) })}
        >
          <p>Tes corrections du texte, du plan et des passages de ce document seront effacées. Le document lui-même ne change pas.</p>
        </FormDialog>
      )}
    </>
  )
}

const tabs = [
  { id: 'passages', label: 'Passages' },
  { id: 'plan', label: 'Plan' },
  { id: 'texte', label: 'Texte' },
] as const
type Tab = (typeof tabs)[number]['id']

/** Le document à gauche, ce qui en a été compris à droite. Sur petit écran, l'un ou l'autre. */
function Workspace({ document, details }: { document: CourseDocument; details: AnalysisDetails }) {
  const [tab, setTab] = useState<Tab>('passages')
  const [page, setPage] = useState(1)
  const [target, setTarget] = useState<{ page: number } | null>(null)
  const [showDocument, setShowDocument] = useState(false)
  const id = document.id

  const show = useCallback((wanted: number) => {
    setPage(wanted)
    setTarget({ page: wanted })
    setShowDocument(true)
  }, [])

  function changeWithArrows(event: KeyboardEvent) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const next = step && tabs.at((tabs.findIndex((t) => t.id === tab) + step) % tabs.length)
    if (!next) return
    setTab(next.id)
    window.document.getElementById(`onglet-${next.id}`)?.focus()
  }

  // Les trois onglets restent montés : une correction commencée n'est pas perdue en changeant d'onglet.
  const panel = (name: Tab, content: ReactNode) => (
    <div role="tabpanel" id={`panneau-${name}`} aria-labelledby={`onglet-${name}`} hidden={tab !== name} className="p-4 sm:p-5">
      {content}
    </div>
  )

  return (
    <>
      <div className="border-b border-line p-2 lg:hidden">
        <Button className="w-full" onClick={() => setShowDocument(!showDocument)}>
          {showDocument ? 'Revenir à l’analyse' : 'Voir le document'}
        </Button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className={`min-w-0 flex-1 flex-col ${showDocument ? 'flex' : 'hidden lg:flex'}`}>
          <DocumentView document={document} initialPage={1} onPage={setPage} target={target} />
        </div>
        <section
          aria-label="Analyse du document"
          className={`min-h-0 w-full flex-col lg:flex lg:w-[28rem] lg:border-l lg:border-line xl:w-[34rem] ${showDocument ? 'hidden' : 'flex'}`}
        >
          <div role="tablist" aria-label="Contenu de l’analyse" onKeyDown={changeWithArrows} className="flex gap-1 border-b border-line px-4">
            {tabs.map(({ id: name, label }) => (
              <button
                key={name}
                id={`onglet-${name}`}
                type="button"
                role="tab"
                aria-selected={tab === name}
                aria-controls={`panneau-${name}`}
                tabIndex={tab === name ? 0 : -1}
                onClick={() => setTab(name)}
                className="-mb-px min-h-11 border-b-2 border-transparent px-3 text-soft hover:text-ink aria-selected:border-primary aria-selected:font-semibold aria-selected:text-ink"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {panel('passages', <ItemsTab documentId={id} details={details} page={page} onShow={show} paged={!isText(document)} />)}
            {panel('plan', <OutlineTab documentId={id} sections={details.sections} pageCount={details.analysis.pageCount} page={page} onShow={show} paged={!isText(document)} />)}
            {panel('texte', <TextTab documentId={id} page={page} paged={!isText(document)} />)}
          </div>
        </section>
      </div>
    </>
  )
}
