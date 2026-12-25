import { useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, Upload, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { TextField } from '../../components/Field'
import { Page } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { count, fileSize } from '../../lib/format'
import type { DocumentRole } from '../../lib/types'
import { useCourses, useOutline } from '../courses/courses'
import { acceptedFiles, documentRoles } from '../documents/documents'
import { organisationKey, useSubjects } from '../subjects/subjects'
import { arrange, askSorting, findChapter, findCourse, findSubject, lessonsFirst, openFile, readSorting, save, stopSorting, type Destination, type SortedFile } from './sorting'

const MAX_FILES = 50
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Step = { name: 'choose' } | { name: 'reading' | 'asking'; done: number; total: number } | { name: 'review' | 'saving' }

/** Dépose des fichiers, vérifie où l'IA locale propose de les ranger, puis les importe. */
export function SortingPage() {
  const client = useQueryClient()
  /** Matière de tous les fichiers, si la personne la connaît. */
  const [subject, setSubject] = useState('')
  const [step, setStep] = useState<Step>({ name: 'choose' })
  const [destinations, setDestinations] = useState<Destination[]>([])
  const [files, setFiles] = useState<SortedFile[]>([])
  const [refused, setRefused] = useState<{ name: string; reason: string }[]>([])
  const [warning, setWarning] = useState('')
  /** Demande d'arrêt : la personne range elle-même, ou quitte la page. */
  const stopped = useRef(false)
  const asking = useRef(false)

  useEffect(() => {
    // En développement, React monte la page deux fois.
    stopped.current = false
    return () => {
      stopped.current = true
      if (asking.current) stopSorting().catch(() => undefined)
    }
  }, [])

  async function start(chosen: File[]) {
    stopped.current = false
    setRefused(chosen.slice(MAX_FILES).map(({ name }) => ({ name, reason: `Pas plus de ${MAX_FILES} fichiers à la fois.` })))
    setWarning('')
    const opened: { file: File; text: string; alreadyIn: string[] }[] = []
    const readable = lessonsFirst(chosen.slice(0, MAX_FILES).map((file) => ({ file })))
    for (const [done, { file }] of readable.entries()) {
      if (stopped.current) return
      setStep({ name: 'reading', done, total: readable.length })
      try {
        opened.push({ file, ...(await openFile(file)) })
      } catch (error) {
        setRefused((list) => [...list, { name: file.name, reason: errorMessage(error) }])
      }
    }
    if (!opened.length) return setStep({ name: 'choose' })
    const proposals = await propose(opened)
    const arranged = arrange(opened, proposals, subject.trim())
    setDestinations(arranged.destinations)
    setFiles(arranged.files)
    setStep({ name: 'review' })
  }

  /** Sans IA, la liste est vide et tout se range à la main. Après un arrêt, elle garde ce qui est déjà proposé. */
  async function propose(opened: { file: File; text: string }[]) {
    let proposals: Awaited<ReturnType<typeof readSorting>>['proposals'] = []
    setStep({ name: 'asking', done: 0, total: opened.length })
    try {
      asking.current = true
      await askSorting(subject.trim(), opened.map(({ file, text }) => ({ name: file.name.slice(-255), text })))
      for (let running = true; running && !stopped.current; ) {
        const sorting = await readSorting()
        proposals = sorting.proposals
        running = sorting.job?.running ?? false
        setStep({ name: 'asking', done: proposals.length, total: opened.length })
        if (sorting.job?.error) setWarning(sorting.job.error)
        if (running) await pause(1000)
      }
      const missing = opened.filter((_, i) => !proposals[i]).length
      if (missing && !stopped.current) setWarning((text) => text || `L’IA n’a pas su ranger ${count(missing, 'fichier')}.`)
    } catch (error) {
      setWarning(errorMessage(error))
    } finally {
      asking.current = false
    }
    return proposals
  }

  function stop() {
    stopped.current = true
    stopSorting().catch(() => undefined)
  }

  const change = (file: File, patch: Partial<SortedFile>) => setFiles((list) => list.map((f) => (f.file === file ? { ...f, ...patch } : f)))

  async function confirm() {
    setStep({ name: 'saving' })
    await save(destinations, files, change)
    await client.invalidateQueries({ queryKey: organisationKey })
    setStep({ name: 'review' })
  }

  function move(file: File, target: string) {
    if (target !== 'new') return change(file, { destination: Number(target) })
    const from = destinations.find((d) => d.id === files.find((f) => f.file === file)?.destination)
    const id = Math.max(...destinations.map((d) => d.id)) + 1
    setDestinations([...destinations, { id, subject: from?.subject ?? '', chapter: from?.chapter ?? '', course: '' }])
    change(file, { destination: id })
  }

  function restart() {
    setFiles([])
    setDestinations([])
    setRefused([])
    setWarning('')
    setSubject('')
    setStep({ name: 'choose' })
  }

  const used = destinations.filter((d) => files.some((f) => f.destination === d.id))
  const remaining = files.filter((f) => !f.imported).length
  const incomplete = used.some((d) => !d.subject.trim() || !d.course.trim())
  const saving = step.name === 'saving'
  const failed = files.some((f) => f.error)

  return (
    <Page
      title="Ranger de nouveaux cours"
      above={
        <p className="mb-3 text-soft">
          <Link to="/matieres" className="underline-offset-4 hover:underline">
            Mes matières
          </Link>
        </p>
      }
    >
      <div className="max-w-3xl space-y-8">
        <datalist id="matieres-connues">
          <SubjectOptions />
        </datalist>
        {refused.length > 0 && (
          <div role="alert" className="space-y-1">
            {refused.map(({ name, reason }) => (
              <p key={name} className="flex gap-2 text-danger">
                <CircleAlert size={18} aria-hidden className="mt-0.5 shrink-0" />
                <span className="min-w-0 wrap-anywhere">
                  {name} : {reason}
                </span>
              </p>
            ))}
          </div>
        )}
        {step.name === 'choose' && <Picker subject={subject} onSubject={setSubject} onChoose={(chosen) => void start(chosen)} />}
        {(step.name === 'reading' || step.name === 'asking') && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-panel p-4">
            <p role="status">
              {step.name === 'reading'
                ? `Lecture du début des fichiers : ${step.done} sur ${step.total}.`
                : `L’IA locale cherche où les ranger : ${step.done} sur ${step.total}. Le premier fichier peut prendre plus d’une minute.`}
            </p>
            {step.name === 'asking' && <Button onClick={stop}>Arrêter et ranger moi-même</Button>}
          </div>
        )}
        {(step.name === 'review' || saving) && (
          <>
            {warning && (
              <p role="status" className="rounded-lg bg-panel p-4">
                {warning} Complète les cases vides toi-même.
              </p>
            )}
            {remaining > 0 && <p className="max-w-prose text-soft">Vérifie chaque proposition : l’IA peut se tromper. Rien n’est créé avant ta validation.</p>}
            {used.map((destination, index) => (
              <Group
                key={destination.id}
                rank={index + 1}
                destination={destination}
                files={files.filter((f) => f.destination === destination.id)}
                others={used.filter((d) => d.id !== destination.id)}
                disabled={saving}
                onChange={(patch) => setDestinations((list) => list.map((d) => (d.id === destination.id ? { ...d, ...patch } : d)))}
                onSubjectEverywhere={() => setDestinations((list) => list.map((d) => (files.some((f) => f.destination === d.id && f.imported) ? d : { ...d, subject: destination.subject })))}
                onRole={(file, role) => change(file, { role })}
                onMove={move}
                onRemove={(file) => (files.length > 1 ? setFiles(files.filter((f) => f.file !== file)) : restart())}
              />
            ))}
            {remaining === 0 && (
              <p role="status" className="max-w-prose">
                Tout est rangé. StudyHub lit maintenant les documents : relis leur analyse, puis prépare la synthèse, les QCM ou les flashcards depuis chaque cours.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {remaining > 0 ? (
                <>
                  <Button variant="primary" disabled={saving || incomplete} onClick={() => void confirm()}>
                    {failed ? 'Réessayer' : `Ranger ${count(remaining, 'fichier')}`}
                  </Button>
                  <Button disabled={saving} onClick={restart}>
                    {remaining < files.length ? 'Laisser les autres' : 'Annuler'}
                  </Button>
                </>
              ) : (
                <Button onClick={restart}>Ranger d’autres fichiers</Button>
              )}
              <p role="status" className="text-soft">
                {saving ? `${files.length - remaining} sur ${files.length} rangés` : incomplete && remaining > 0 ? 'Donne une matière et un cours à chaque groupe.' : ''}
              </p>
            </div>
          </>
        )}
      </div>
    </Page>
  )
}

function SubjectOptions() {
  return useSubjects().data?.map((s) => <option key={s.id} value={s.name} />)
}

function Picker({ subject, onSubject, onChoose }: { subject: string; onSubject: (name: string) => void; onChoose: (files: File[]) => void }) {
  const known = findSubject(useSubjects().data ?? [], subject)
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const allow = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    setOver(true)
  }
  return (
    <section
      aria-label="Fichiers à ranger"
      onDragOver={allow}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        const dropped = [...event.dataTransfer.files]
        if (dropped.length) onChoose(dropped)
      }}
      className={`space-y-4 rounded-lg border-2 border-dashed p-6 sm:p-10 ${over ? 'border-primary bg-panel' : 'border-field'}`}
    >
      <p className="max-w-prose">
        Dépose ici tes nouveaux fichiers, même de plusieurs matières. L’IA locale lit leur début et propose une matière, un chapitre et un cours pour chacun. Tu vérifies avant que quoi que ce soit soit créé.
      </p>
      <TextField
        label="Matière de ces fichiers (facultatif)"
        list="matieres-connues"
        maxLength={120}
        value={subject}
        hint={!subject.trim() ? 'Écris-la si tu commences une nouvelle matière. Sinon, l’IA la cherche, mais elle peut la confondre avec une matière voisine.' : known ? 'Déjà dans StudyHub. L’IA cherche seulement le chapitre et le cours.' : 'Nouvelle matière, elle sera créée quand tu valideras.'}
        onChange={(e) => onSubject(e.target.value)}
      />
      <Button variant="primary" onClick={() => input.current?.click()}>
        <Upload size={18} aria-hidden /> Choisir des fichiers
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={acceptedFiles}
        aria-label="Fichiers à ranger"
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])]
          event.target.value = ''
          if (chosen.length) onChoose(chosen)
        }}
      />
      <p className="text-sm text-soft">PDF, DOCX, PPTX, TXT ou Markdown, 200 Mo au maximum par fichier. Ils restent sur ton ordinateur.</p>
    </section>
  )
}

interface GroupProps {
  rank: number
  destination: Destination
  files: SortedFile[]
  others: Destination[]
  disabled: boolean
  onChange: (patch: Partial<Destination>) => void
  onSubjectEverywhere: () => void
  onRole: (file: File, role: DocumentRole) => void
  onMove: (file: File, target: string) => void
  onRemove: (file: File) => void
}

function Group({ rank, destination, files, others, disabled, onChange, onSubjectEverywhere, onRole, onMove, onRemove }: GroupProps) {
  const id = useId()
  const subject = findSubject(useSubjects().data ?? [], destination.subject)
  const courses = (useCourses().data ?? []).filter((c) => c.subjectId === subject?.id)
  const course = findCourse(courses, destination.course)
  // Une partie déjà importée : le cours ne change plus.
  const imported = files.find((f) => f.imported)
  const locked = disabled || imported !== undefined

  return (
    <section aria-label={`Groupe ${rank}`} className="space-y-4 rounded-lg bg-panel p-4 sm:p-5">
      {imported?.imported ? (
        <p className="text-lg font-semibold wrap-anywhere">
          <Link to={`/cours/${imported.imported.courseId}`} className="underline underline-offset-4">
            {destination.course}
          </Link>
          <span className="block text-base font-normal text-soft">{[destination.subject, destination.chapter].filter(Boolean).join(', ')}</span>
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Matière"
            list="matieres-connues"
            maxLength={120}
            disabled={locked}
            value={destination.subject}
            hint={!destination.subject.trim() ? 'À compléter.' : subject ? 'Déjà dans StudyHub.' : 'Nouvelle matière, elle sera créée.'}
            onChange={(e) => onChange({ subject: e.target.value })}
          />
          {subject ? (
            <KnownChapter subjectId={subject.id} destination={destination} disabled={locked} known={course !== undefined} onChange={onChange} />
          ) : (
            <TextField label="Chapitre (facultatif)" maxLength={200} disabled={locked} value={destination.chapter} hint={destination.chapter.trim() ? 'Nouveau chapitre, il sera créé.' : undefined} onChange={(e) => onChange({ chapter: e.target.value })} />
          )}
          <div className="sm:col-span-2">
            <TextField
              label="Cours"
              list={`${id}-cours`}
              maxLength={200}
              disabled={locked}
              value={destination.course}
              hint={!destination.course.trim() ? 'À compléter.' : course ? 'Déjà dans StudyHub, les fichiers s’y ajoutent.' : 'Nouveau cours, il sera créé.'}
              onChange={(e) => onChange({ course: e.target.value })}
            />
            <datalist id={`${id}-cours`}>
              {courses.map((c) => (
                <option key={c.id} value={c.title} />
              ))}
            </datalist>
          </div>
        </div>
      )}
      {!locked && destination.subject.trim() && others.some((d) => d.subject !== destination.subject) && (
        <Button variant="quiet" className="-ml-3.5" onClick={onSubjectEverywhere}>
          Mettre cette matière partout
        </Button>
      )}
      <ul className="divide-y divide-line">
        {files.map((item) => (
          <Row key={`${item.file.name}-${item.file.size}`} item={item} others={others} disabled={disabled} single={files.length === 1} onRole={onRole} onMove={onMove} onRemove={onRemove} />
        ))}
      </ul>
    </section>
  )
}

function KnownChapter({ subjectId, destination, disabled, known, onChange }: { subjectId: string; destination: Destination; disabled: boolean; known: boolean; onChange: GroupProps['onChange'] }) {
  const id = useId()
  const outline = useOutline(subjectId).data
  const chapters = outline?.chapters ?? []
  const course = findCourse(outline?.courses ?? [], destination.course)
  const title = known && course ? (chapters.find((c) => c.id === course.chapterId)?.title ?? '') : destination.chapter
  return (
    <div>
      <TextField
        label="Chapitre (facultatif)"
        list={id}
        maxLength={200}
        disabled={disabled || known}
        value={title}
        hint={known ? 'Celui du cours existant.' : !title.trim() ? undefined : findChapter(chapters, title) ? 'Déjà dans StudyHub.' : 'Nouveau chapitre, il sera créé.'}
        onChange={(e) => onChange({ chapter: e.target.value })}
      />
      <datalist id={id}>
        {chapters.map((c) => (
          <option key={c.id} value={c.title} />
        ))}
      </datalist>
    </div>
  )
}

const select = 'min-h-10 min-w-0 max-w-full rounded-md border border-field bg-page px-2'

function Row({ item, others, disabled, single, onRole, onMove, onRemove }: { item: SortedFile; others: Destination[]; disabled: boolean; single: boolean } & Pick<GroupProps, 'onRole' | 'onMove' | 'onRemove'>) {
  const { file, role, alreadyIn, sending, error, imported, destination } = item
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-52">
          <p className="font-medium wrap-anywhere">{file.name}</p>
          <p className="flex items-center gap-1.5 text-sm text-soft">
            {imported && <Check size={16} aria-hidden className="shrink-0" />}
            {imported ? 'Rangé' : sending ? 'Import en cours…' : fileSize(file.size)}
          </p>
        </div>
        {!imported && (
          <>
            <select aria-label={`Type de ${file.name}`} value={role} disabled={disabled} onChange={(e) => onRole(file, e.target.value as DocumentRole)} className={select}>
              {documentRoles.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {(others.length > 0 || !single) && (
              <select aria-label={`Déplacer ${file.name}`} value={destination} disabled={disabled} onChange={(e) => onMove(file, e.target.value)} className={`${select} w-44`}>
                <option value={destination}>Dans ce cours</option>
                {others.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.course || 'Cours sans titre'}
                  </option>
                ))}
                {!single && <option value="new">Un autre cours</option>}
              </select>
            )}
            <Button variant="quiet" className="px-2.5" aria-label={`Ne pas ranger ${file.name}`} disabled={disabled} onClick={() => onRemove(file)}>
              <X size={18} aria-hidden />
            </Button>
          </>
        )}
      </div>
      {alreadyIn.length > 0 && !imported && <p className="text-sm">Ce fichier est déjà dans StudyHub : {alreadyIn.join(', ')}.</p>}
      {error && (
        <p className="flex gap-2 text-sm text-danger">
          <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </li>
  )
}
