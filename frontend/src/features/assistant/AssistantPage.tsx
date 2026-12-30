import { Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button } from '../../components/Button'
import { HistoryArrows } from '../../components/HistoryArrows'
import { FormDialog } from '../../components/Dialog'
import { TextField } from '../../components/Field'
import { Menu } from '../../components/Menu'
import { LoadError, Loading, useDocumentTitle } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { count } from '../../lib/format'
import type { AiStatus, Cloud, CloudMode, Conversation, ConversationDetails, Course, Message, SearchStatus, Subject } from '../../lib/types'
import { useCloud } from '../cloud/cloud'
import { useCourses } from '../courses/courses'
import { useAiStatus } from '../models/models'
import { useSubjects } from '../subjects/subjects'
import { NotificationBell } from '../notifications/NotificationBell'
import { CloudFailure } from './CloudFailure'
import { Composer } from './Composer'
import {
  useAnswer,
  useAsk,
  useConversation,
  useConversations,
  useDeleteConversation,
  useUpdateConversation,
  type Scope,
} from './conversations'
import { Messages } from './Messages'
import { readyDocuments, useSearchStatus } from './search'

export function AssistantPage() {
  const { conversationId } = useParams()
  const details = useConversation(conversationId)
  const status = useAiStatus()
  const subjects = useSubjects()
  const courses = useCourses()
  const search = useSearchStatus()
  const cloud = useCloud()
  // La réponse en cours vit ici : elle reste suivie si on ouvre une autre conversation.
  const answer = useAnswer()
  // Réponse commencée avant de quitter la page, ou depuis un autre onglet.
  const found = details.data?.answering && !answer.live ? details.data.conversation.id : undefined
  const { follow } = answer
  useEffect(() => {
    if (found) void follow(found)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `follow` change à chaque rendu
  }, [found])

  let content
  const failed = [details, status, subjects, courses, search, cloud].find((query) => query.isError)
  if (failed) content = <LoadError error={failed.error} retry={() => void failed.refetch()} />
  else if ((conversationId && details.isPending) || !status.data || !subjects.data || !courses.data || !search.data || !cloud.data) content = <Loading />
  else
    content = (
      <Chat
        details={conversationId ? details.data : undefined}
        status={status.data}
        retryStatus={() => void status.refetch()}
        subjects={subjects.data}
        courses={courses.data}
        search={search.data}
        cloud={cloud.data}
        answer={answer}
      />
    )
  return (
    <div className="mx-auto max-w-6xl max-lg:flex max-lg:flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0 max-lg:order-2">{content}</div>
      <History currentId={conversationId} />
    </div>
  )
}

function History({ currentId }: { currentId: string | undefined }) {
  const conversations = useConversations()
  const [open, setOpen] = useState(false)
  const total = conversations.data?.length ?? 0
  return (
    <aside aria-labelledby="historique" className="px-5 pt-6 lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-l lg:border-line lg:px-4 lg:py-8">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/assistant"
          onClick={() => setOpen(false)}
          className="inline-flex min-h-10 items-center gap-2 rounded-md border border-line px-3.5 font-medium hover:bg-hover"
        >
          <Plus size={18} aria-hidden /> Nouvelle conversation
        </Link>
        {total > 0 && (
          <Button variant="quiet" className="lg:hidden" aria-expanded={open} aria-controls="conversations" onClick={() => setOpen(!open)}>
            Historique ({total})
          </Button>
        )}
      </div>
      <nav id="conversations" aria-labelledby="historique" className={`mt-6 ${open ? '' : 'max-lg:hidden'}`}>
        <h2 id="historique" className="mb-2 px-2 font-semibold">
          Conversations
        </h2>
        {conversations.isError && <p className="px-2 text-danger">{errorMessage(conversations.error)}</p>}
        {conversations.data && total === 0 && <p className="px-2 text-soft">Tes conversations apparaîtront ici.</p>}
        <ul>
          {conversations.data?.map((conversation) => (
            <li key={conversation.id}>
              <Link
                to={`/assistant/${conversation.id}`}
                aria-current={conversation.id === currentId ? 'page' : undefined}
                onClick={() => setOpen(false)}
                className="block truncate rounded-md px-2 py-2 hover:bg-hover aria-[current]:bg-panel aria-[current]:font-semibold"
              >
                {conversation.title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  )
}

interface ChatProps {
  details: ConversationDetails | undefined
  status: AiStatus
  retryStatus: () => void
  subjects: Subject[]
  courses: Course[]
  search: SearchStatus
  cloud: Cloud
  answer: ReturnType<typeof useAnswer>
}

function Chat({ details, status, retryStatus, subjects, courses, search, cloud, answer }: ChatProps) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [chosenModel, setChosenModel] = useState<string | null>(null)
  const [chosenMode, setChosenMode] = useState<CloudMode | null>(null)
  const [chosenCloudModel, setChosenCloudModel] = useState<string | null>(null)
  const [wholeHistory, setWholeHistory] = useState(false)
  const [thinking, setThinking] = useState(false)
  const [wantsDocuments, setWantsDocuments] = useState(true)
  const conversation = details?.conversation
  const id = conversation?.id
  useDocumentTitle(conversation?.title ?? 'Assistant IA')

  const scope: Scope = conversation ?? { courseId: params.get('cours'), subjectId: params.get('matiere') }
  const ask = useAsk(id, scope)
  const ready = readyDocuments(search, scope, courses)
  // Même en ligne, la recherche dans les documents se fait sur l'ordinateur, avec Ollama.
  const useDocuments = ready > 0 && wantsDocuments && status.available

  const installed = (name: string | null | undefined) => status.models.find((m) => m.name === name)
  const model = installed(chosenModel) ?? installed(conversation?.model) ?? installed(status.defaultModel)
  const cloudModels = cloud.providers.flatMap((p) => p.models)
  const cloudModel = cloudModels.find((m) => m.id === chosenCloudModel) ?? cloudModels.find((m) => m.id === cloud.cloudModelId)
  const mode: CloudMode = cloudModel ? (chosenMode ?? cloud.mode) : 'LOCAL'
  // Échanges qu'aucune autorisation de cours ne couvre, et que ce fournisseur n'a pas reçus.
  const personal = details?.messages.filter((m) => m.role === 'ASSISTANT' && !m.aboutCourse && m.provider?.id !== cloudModel?.providerId).length ?? 0
  const live = answer.live?.conversationId === id ? answer.live : null
  const failure = answer.failure && answer.failure.conversationId === id ? answer.failure : null
  const failed = failure?.options

  let blocked: string | null = null
  if (mode === 'CLOUD') blocked = null
  else if (status.available && !model) blocked = 'Installe d’abord un modèle : la marche à suivre est dans Paramètres, Modèles d’IA.'
  else if (!model) blocked = 'L’assistant n’est pas disponible pour l’instant.'
  if (!blocked && answer.live && !live) blocked = 'Une réponse est en cours dans une autre conversation.'

  const respond = (conversationId: string, documents = useDocuments) =>
    void answer.start(conversationId, {
      mode,
      model: model?.name ?? null,
      cloudModelId: mode === 'CLOUD' ? (cloudModel?.id ?? null) : null,
      thinking: mode === 'AUTOMATIC' ? thinking : mode === 'LOCAL' && thinking && (model?.thinking ?? false),
      documents,
      wholeHistory: mode === 'CLOUD' && personal > 0 && wholeHistory,
    })

  async function send(question: string) {
    const saved = await ask.mutateAsync(question)
    if (!id) void navigate(`/assistant/${saved.conversation.id}`, { replace: true })
    respond(saved.conversation.id)
  }

  useFollow(live?.text)
  useShowLatest(id, details?.messages)

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] flex-col px-5 pt-3 sm:px-10 md:min-h-dvh">
      <div className="mb-2 flex items-center justify-between">
        <HistoryArrows />
        <NotificationBell />
      </div>
      <header className="mb-8 flex items-start justify-between gap-4">
        <h1 className="text-2xl font-semibold text-balance wrap-anywhere">{conversation?.title ?? 'Assistant IA'}</h1>
        {conversation && <ConversationMenu conversation={conversation} />}
      </header>
      <div className="flex-1 pb-8">
        {!status.available && mode !== 'CLOUD' && (
          <div role="alert" className="mb-8 max-w-prose space-y-3 rounded-lg bg-panel p-4">
            <p>{status.problem}</p>
            <p>Tes cours, tes documents et tes conversations restent consultables.</p>
            <Button onClick={retryStatus}>Réessayer</Button>
          </div>
        )}
        {details ? (
          <Messages
            messages={details.messages}
            live={live}
            canRetry={!blocked && !live && !details.answering}
            onRetry={(documents) => respond(details.conversation.id, documents)}
          />
        ) : (
          <Welcome scope={scope} subjects={subjects} courses={courses} documents={useDocuments} disabled={blocked !== null || ask.isPending} onAsk={send} />
        )}
        {failure ? (
          <CloudFailure
            problem={failure}
            onAllowed={() => id && (failed ? void answer.start(id, failed) : respond(id))}
            onLocal={
              model && failed && failed.mode !== 'LOCAL'
                ? () => {
                    setChosenMode('LOCAL')
                    if (id) void answer.start(id, { ...failed, mode: 'LOCAL', model: model.name, cloudModelId: null, wholeHistory: false })
                  }
                : null
            }
          />
        ) : (
          ask.error && (
            <p role="alert" className="mt-6 text-danger">
              {errorMessage(ask.error)}
            </p>
          )
        )}
        <p role="status" className="sr-only">
          {live ? 'Réponse en cours de rédaction.' : details?.messages.at(-1)?.role === 'ASSISTANT' ? 'Réponse affichée.' : ''}
        </p>
      </div>
      <div className="bottom-0 bg-page pb-4 sm:sticky">
        <Composer
          blocked={blocked}
          answering={live !== null}
          stopping={answer.stop.isPending}
          onSend={send}
          onStop={() => id && answer.stop.mutate(id)}
        >
          {conversation ? (
            <SavedScope conversation={conversation} subjects={subjects} courses={courses} documents={useDocuments} />
          ) : (
            <ScopeSelect
              scope={scope}
              subjects={subjects}
              courses={courses}
              documents={useDocuments}
              onChange={({ courseId, subjectId }) =>
                setParams(courseId ? { cours: courseId } : subjectId ? { matiere: subjectId } : {}, { replace: true })
              }
            />
          )}
          {ready > 0 && status.available && (
            <label className="flex min-h-10 items-center gap-2 px-1">
              <input type="checkbox" className="size-4 accent-primary" checked={wantsDocuments} onChange={(e) => setWantsDocuments(e.target.checked)} />
              Avec mes documents
            </label>
          )}
          {cloudModel && (
            <select aria-label="Où répondre" className={select} value={mode} onChange={(event) => setChosenMode(event.target.value as CloudMode)}>
              <option value="LOCAL">Sur mon ordinateur</option>
              <option value="AUTOMATIC">Automatique</option>
              <option value="CLOUD">En ligne</option>
            </select>
          )}
          {mode === 'CLOUD' && (
            <select aria-label="Modèle en ligne" className={select} value={cloudModel?.id} onChange={(event) => setChosenCloudModel(event.target.value)}>
              {cloudModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.provider})
                </option>
              ))}
            </select>
          )}
          {mode === 'CLOUD' && personal > 0 && (
            <label className="flex min-h-10 items-center gap-2 px-1">
              <input type="checkbox" className="size-4 accent-primary" checked={wholeHistory} onChange={(e) => setWholeHistory(e.target.checked)} />
              Envoyer aussi {count(personal, 'échange resté', 'échanges restés')} ici
            </label>
          )}
          {mode === 'AUTOMATIC' && (
            <label className="flex min-h-10 items-center gap-2 px-1">
              <input type="checkbox" className="size-4 accent-primary" checked={thinking} onChange={(e) => setThinking(e.target.checked)} />
              Question difficile
            </label>
          )}
          {mode === 'LOCAL' && model && (
            <select aria-label="Modèle" className={select} value={model.name} onChange={(event) => setChosenModel(event.target.value)}>
              {status.models.map((m) => (
                <option key={m.name}>{m.name}</option>
              ))}
            </select>
          )}
          {mode === 'LOCAL' && model?.thinking && (
            <label className="flex min-h-10 items-center gap-2 px-1">
              <input type="checkbox" className="size-4 accent-primary" checked={thinking || model.alwaysThinking} disabled={model.alwaysThinking} onChange={(e) => setThinking(e.target.checked)} />
              {model.alwaysThinking ? 'Réfléchit toujours' : 'Réfléchir avant'}
            </label>
          )}
        </Composer>
        <p className="mt-2 text-sm text-soft">
          {mode === 'CLOUD' && `Ta question partira chez ${cloudModel?.provider}. `}
          {mode === 'CLOUD' && ready > 0 && !status.available && 'Ollama est arrêté : la recherche dans tes documents est impossible pour l’instant. '}
          {useDocuments
            ? `Réponse cherchée dans ${count(ready, 'document validé', 'documents validés')}. Le modèle peut mal comprendre : vérifie les passages cités.`
            : ready > 0
              ? 'Le modèle répondra avec ses propres connaissances, sans lire tes documents. Il peut se tromper : vérifie avec ton cours.'
              : 'Aucun document validé pour ce choix : le modèle répondra avec ses propres connaissances. Il peut se tromper.'}
          {search.waiting > 0 && ` ${count(search.waiting, 'document validé se prépare', 'documents validés se préparent')}.`}
          {search.problem && ` ${search.problem}`}
        </p>
      </div>
    </div>
  )
}

const select = 'min-h-10 max-w-44 truncate rounded-md border border-line bg-page px-2 hover:bg-hover'

/** Suit la rédaction en bas de page, sauf si la personne est remontée pour relire. */
function useFollow(text: string | undefined) {
  useEffect(() => {
    if (text === undefined) return
    const root = document.documentElement
    if (root.scrollHeight - window.innerHeight - window.scrollY < 160) window.scrollTo({ top: root.scrollHeight })
  }, [text])
}

/** Montre la fin de la conversation à son ouverture et après chaque message, sans cacher le début d'une réponse. */
function useShowLatest(id: string | undefined, messages: Message[] | undefined) {
  const opened = useRef<string>(undefined)
  const last = messages?.at(-1)
  useEffect(() => {
    if (!id) return
    const bottom = document.documentElement.scrollHeight
    const question = [...document.querySelectorAll('[data-question]')].at(-1)
    const top = question ? question.getBoundingClientRect().top + window.scrollY - 16 : bottom
    if (opened.current !== id || last?.role === 'USER') window.scrollTo({ top: bottom })
    else if (top > window.scrollY) window.scrollTo({ top: Math.min(top, bottom) })
    opened.current = id
  }, [id, last?.id, last?.role])
}

interface ScopeProps {
  subjects: Subject[]
  courses: Course[]
  /** La réponse sera cherchée dans les documents. */
  documents: boolean
}

function ScopeSelect({ scope, subjects, courses, documents, onChange }: ScopeProps & { scope: Scope; onChange: (scope: Scope) => void }) {
  // Un cours d'une matière archivée n'est pas dans la liste : on affiche alors le premier choix.
  const known = courses.some((c) => c.id === scope.courseId) || subjects.some((s) => s.id === scope.subjectId)
  return (
    <select
      aria-label="Cours ou matière"
      className={select}
      value={known ? (scope.courseId ? `cours:${scope.courseId}` : `matiere:${scope.subjectId}`) : ''}
      onChange={(event) => {
        const [kind, id = null] = event.target.value.split(':')
        onChange({ courseId: kind === 'cours' ? id : null, subjectId: kind === 'matiere' ? id : null })
      }}
    >
      <option value="">{documents ? 'Tous mes cours' : 'Sans cours'}</option>
      {subjects.map((subject) => (
        <optgroup key={subject.id} label={subject.name}>
          <option value={`matiere:${subject.id}`}>Toute la matière {subject.name}</option>
          {courses
            .filter((course) => course.subjectId === subject.id)
            .map((course) => (
              <option key={course.id} value={`cours:${course.id}`}>
                {course.title}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  )
}

function SavedScope({ conversation, ...lists }: ScopeProps & { conversation: Conversation }) {
  const update = useUpdateConversation(conversation)
  return (
    <>
      <ScopeSelect scope={conversation} {...lists} onChange={(scope) => update.mutate(scope)} />
      {update.isError && (
        <span role="alert" className="text-sm text-danger">
          {errorMessage(update.error)}
        </span>
      )}
    </>
  )
}

interface WelcomeProps extends ScopeProps {
  scope: Scope
  disabled: boolean
  onAsk: (question: string) => Promise<unknown>
}

function Welcome({ scope, subjects, courses, documents, disabled, onAsk }: WelcomeProps) {
  const name = courses.find((c) => c.id === scope.courseId)?.title ?? subjects.find((s) => s.id === scope.subjectId)?.name
  const suggestions = documents
    ? name
      ? [
          `Quelles définitions faut-il connaître sur « ${name} » ?`,
          `Quels exemples mon cours donne-t-il sur « ${name} » ?`,
          `Pose-moi une question sur « ${name} », puis attends ma réponse.`,
        ]
      : []
    : name
    ? [
        `Quelles sont les notions essentielles à connaître sur « ${name} » ?`,
        `Quelles erreurs fait-on souvent sur « ${name} » ?`,
        `Pose-moi une question sur « ${name} », puis attends ma réponse.`,
      ]
    : ['Aide-moi à organiser mes révisions pour la semaine.', 'Comment vérifier que j’ai vraiment compris un cours ?']
  return (
    <div className="max-w-prose">
      <p>
        {documents
          ? `Pose une question sur ${name ? `« ${name} »` : 'tes cours'}. La réponse sera tirée de tes documents, avec les passages utilisés. S’ils n’en parlent pas, l’assistant te le dira.`
          : name
            ? `Pose une question sur « ${name} ». Le modèle connaît le titre et la description, pas le contenu de tes documents.`
            : 'Pose une question, ou choisis d’abord un cours sous le champ de saisie.'}
      </p>
      {suggestions.length > 0 && <h2 className="mt-8 mb-2 font-semibold">Pour commencer</h2>}
      <ul>
        {suggestions.map((suggestion) => (
          <li key={suggestion}>
            <button
              type="button"
              disabled={disabled}
              // L'erreur éventuelle est affichée sous la conversation.
              onClick={() => void onAsk(suggestion).catch(() => undefined)}
              className="min-h-10 w-full rounded-md px-2 py-2 text-left text-primary hover:bg-panel disabled:opacity-50"
            >
              {suggestion}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConversationMenu({ conversation }: { conversation: Conversation }) {
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const [title, setTitle] = useState('')
  const update = useUpdateConversation(conversation)
  const remove = useDeleteConversation(conversation.id)
  const close = () => setDialog(null)
  return (
    <>
      <Menu
        label="Actions sur la conversation"
        items={[
          {
            label: 'Renommer',
            onSelect: () => {
              setTitle(conversation.title)
              update.reset()
              setDialog('rename')
            },
          },
          { label: 'Supprimer', danger: true, onSelect: () => setDialog('delete') },
        ]}
      />
      {dialog === 'rename' && (
        <FormDialog
          title="Renommer la conversation"
          submitLabel="Enregistrer"
          pending={update.isPending}
          error={update.error}
          onClose={close}
          onSubmit={() => update.mutate({ title }, { onSuccess: close })}
        >
          <TextField label="Titre" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
        </FormDialog>
      )}
      {dialog === 'delete' && (
        <FormDialog
          title="Supprimer cette conversation ?"
          submitLabel="Supprimer"
          danger
          pending={remove.isPending}
          error={remove.error}
          onClose={close}
          onSubmit={() => remove.mutate(undefined, { onSuccess: () => void navigate('/assistant') })}
        >
          <p>Les questions et les réponses de « {conversation.title} » seront effacées. Tes cours ne changent pas.</p>
        </FormDialog>
      )}
    </>
  )
}
