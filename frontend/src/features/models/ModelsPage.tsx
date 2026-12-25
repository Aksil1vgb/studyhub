import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { Markdown } from '../../components/Markdown'
import { LoadError, Loading, Page } from '../../components/Page'
import { errorMessage } from '../../lib/api'
import { dateTime, decimal, fileSize } from '../../lib/format'
import type { AiStatus, BenchmarkState, LocalModel, ModelMeasure } from '../../lib/types'
import { useAiStatus, useBenchmark, useChooseDefaultModel, useStartBenchmark, useStopBenchmark } from './models'

const link = 'text-primary underline underline-offset-4'

export function ModelsPage() {
  const status = useAiStatus()
  const benchmark = useBenchmark()
  if (status.isPending || benchmark.isPending) return <Loading />
  if (status.isError) return <LoadError error={status.error} retry={() => void status.refetch()} />
  if (benchmark.isError) return <LoadError error={benchmark.error} retry={() => void benchmark.refetch()} />
  return (
    <Page
      title="Modèles d’IA"
      above={
        <p className="mb-3 text-soft">
          <Link to="/parametres" className="underline-offset-4 hover:underline">
            Paramètres
          </Link>
        </p>
      }
    >
      <div className="space-y-12">
        {status.data.available ? (
          <Installed status={status.data} benchmark={benchmark.data} />
        ) : (
          <div role="alert" className="max-w-prose space-y-4">
            <p>{status.data.problem}</p>
            <Button disabled={status.isFetching} onClick={() => void status.refetch()}>
              Réessayer
            </Button>
          </div>
        )}
        <Answers measures={benchmark.data.measures} />
      </div>
    </Page>
  )
}

function Installed({ status, benchmark }: { status: AiStatus; benchmark: BenchmarkState }) {
  const choose = useChooseDefaultModel()
  const start = useStartBenchmark()
  const stop = useStopBenchmark()
  const { running } = benchmark
  // Le choix s'affiche tout de suite, sans attendre l'enregistrement.
  const defaultModel = choose.isPending ? choose.variables : status.defaultModel
  const error = choose.error ?? start.error ?? stop.error

  if (status.models.length === 0) {
    return (
      <p className="max-w-prose">
        Ollama fonctionne, mais aucun modèle de conversation n’est installé. Ouvre un terminal et lance{' '}
        <code className="rounded bg-panel px-1 font-mono">ollama pull qwen3:8b</code>, puis recharge cette page.
      </p>
    )
  }
  return (
    <section aria-labelledby="installes" className="space-y-5">
      <h2 id="installes" className="text-xl font-semibold">
        Sur cet ordinateur
      </h2>
      <p className="max-w-prose">
        Le modèle par défaut est proposé dans chaque nouvelle conversation. La vitesse est mesurée en jetons par seconde : un jeton est un
        morceau de mot, et un mot français en compte souvent un ou deux.
      </p>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tableau des modèles">
        <table className="w-full min-w-2xl text-left">
          <thead className="text-soft">
            <tr className="border-b border-line">
              {['Modèle', 'Taille', 'Vitesse', 'Chargement', 'Carte graphique'].map((title) => (
                <th key={title} scope="col" className="py-2 pr-4 font-medium">
                  {title}
                </th>
              ))}
              <td />
            </tr>
          </thead>
          <tbody>
            {status.models.map((model) => (
              <Row
                key={model.name}
                model={model}
                measure={benchmark.measures.find((m) => m.model === model.name)}
                isDefault={model.name === defaultModel}
                onDefault={() => choose.mutate(model.name)}
                measureDisabled={running != null || start.isPending}
                onMeasure={() => start.mutate({ models: [model.name] })}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div role="status">
        {running && (
          <p>
            Mesure de {running.model} : question {Math.min(running.done + 1, running.total)} sur {running.total}. L’assistant est indisponible
            pendant ce temps.
          </p>
        )}
      </div>
      {running ? (
        <Button disabled={stop.isPending} onClick={() => stop.mutate()}>
          Arrêter la mesure
        </Button>
      ) : (
        <Button variant="primary" disabled={start.isPending} onClick={() => start.mutate({ models: status.models.map((m) => m.name) })}>
          Comparer tous les modèles
        </Button>
      )}
      {(error ?? benchmark.error) && (
        <p role="alert" className="text-danger">
          {error ? errorMessage(error) : benchmark.error}
        </p>
      )}
      <p className="max-w-prose text-soft">
        Si une partie du modèle n’est pas sur la carte graphique, le processeur prend le relais et les réponses sont nettement plus lentes.
        Ferme alors les jeux et les applications lourdes. Ollama {status.version}.
      </p>
    </section>
  )
}

interface RowProps {
  model: LocalModel
  measure: ModelMeasure | undefined
  isDefault: boolean
  onDefault: () => void
  measureDisabled: boolean
  onMeasure: () => void
}

function Row({ model, measure, isDefault, onDefault, measureDisabled, onMeasure }: RowProps) {
  const cell = 'py-3 pr-4 align-top'
  return (
    <tr className="border-b border-line">
      <th scope="row" className={`${cell} font-normal`}>
        <label className="flex items-start gap-3">
          <input type="radio" name="modele" className="mt-1 size-4 accent-primary" checked={isDefault} onChange={onDefault} />
          <span>
            <span className="font-medium">{model.name}</span>
            {isDefault && <span className="text-soft"> (par défaut)</span>}
            {model.thinking && (
              <span className="block text-sm text-soft">
                {model.alwaysThinking ? 'Réfléchit toujours avant de répondre' : 'Peut réfléchir avant de répondre'}
              </span>
            )}
          </span>
        </label>
      </th>
      <td className={cell}>{fileSize(model.sizeBytes)}</td>
      {measure ? (
        <>
          <td className={cell}>
            {decimal(measure.tokensPerSecond)} jetons/s
            <span className="block text-sm text-soft">{dateTime(measure.measuredAt)}</span>
          </td>
          <td className={cell}>{decimal(measure.loadMs / 1000)} s</td>
          <td className={cell}>{measure.gpuPercent === null ? 'Inconnu' : `${measure.gpuPercent} %`}</td>
        </>
      ) : (
        <td colSpan={3} className={`${cell} text-soft`}>
          Pas encore mesuré
        </td>
      )}
      <td className="py-2 text-right">
        <Button variant="quiet" disabled={measureDisabled} onClick={onMeasure} aria-label={`Mesurer ${model.name}`}>
          Mesurer
        </Button>
      </td>
    </tr>
  )
}

/** Réponses des modèles aux mêmes questions. Aucune note : c'est à la personne de juger. */
function Answers({ measures }: { measures: ModelMeasure[] }) {
  const questions = [...new Map(measures.flatMap((m) => m.answers).map((a) => [a.prompt, a])).values()]
  if (questions.length === 0) return null
  return (
    <section aria-labelledby="reponses" className="space-y-4">
      <h2 id="reponses" className="text-xl font-semibold">
        Leurs réponses aux mêmes questions
      </h2>
      <p className="max-w-prose">
        StudyHub ne note pas les réponses. Compare-les à la réponse attendue pour choisir. Seule la question « Raisonner » laisse le modèle
        réfléchir avant de répondre, s’il sait le faire. DeepSeek R1 réfléchit à chaque question.
      </p>
      {questions.map((question) => (
        <details key={question.prompt} className="rounded-lg border border-line">
          <summary className="cursor-pointer rounded-lg px-4 py-3 font-medium hover:bg-panel">{question.title}</summary>
          <div className="space-y-5 border-t border-line p-4">
            <p className="max-w-prose">{question.prompt}</p>
            <p className="max-w-prose rounded-md bg-panel p-3">
              <strong className="font-semibold">Réponse attendue.</strong> {question.expected}
            </p>
            <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
              {measures.map((measure) => {
                const answer = measure.answers.find((a) => a.prompt === question.prompt)
                return (
                  answer && (
                    <div key={measure.model} className="min-w-0">
                      <h3 className="mb-2 font-semibold">
                        {measure.model} <span className="font-normal text-soft">({decimal(answer.durationMs / 1000)} s)</span>
                      </h3>
                      {answer.text ? <Markdown>{answer.text}</Markdown> : <p className="text-soft">Aucune réponse.</p>}
                      {answer.truncated && <p className="mt-2 text-sm text-soft">Réponse coupée : longueur maximale atteinte.</p>}
                    </div>
                  )
                )
              })}
            </div>
          </div>
        </details>
      ))}
      <p>
        <Link to="/assistant" className={link}>
          Ouvrir l’assistant
        </Link>
      </p>
    </section>
  )
}
