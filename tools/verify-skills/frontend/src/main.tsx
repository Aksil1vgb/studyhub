// Utilise chaque module extrait, pour que la compilation les couvre tous
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import './app/theme.css'
import { streamAnswer } from './features/assistant/streamAnswer'
import { subjectQueries, useCreateSubject } from './features/subjects/queries'
import { VisualRenderer } from './visuals/VisualRenderer'

function Demo() {
  const { data } = useQuery(subjectQueries.list())
  const create = useCreateSubject()
  return (
    <main className="bg-surface text-ink border-line">
      <button type="button" onClick={() => create.mutate('Test')}>{data?.length ?? 0}</button>
      <button
        type="button"
        onClick={() =>
          void streamAnswer('/api', {}, new AbortController().signal, { onSources: () => undefined, onToken: () => undefined })
        }
      >
        Demander
      </button>
      <VisualRenderer config={{}} />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <Demo />
  </QueryClientProvider>,
)
