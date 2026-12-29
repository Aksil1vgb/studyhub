import { lazy, Suspense, useMemo } from 'react'
import { createBrowserRouter, Link, RouterProvider } from 'react-router'
import { Button } from '../components/Button'
import { LoadError, Loading, Page } from '../components/Page'
import { useAuthStatus } from '../features/auth/auth'
import { AssistantPage } from '../features/assistant/AssistantPage'
import { AuthPage } from '../features/auth/AuthPage'
import { CloudPage } from '../features/cloud/CloudPage'
import { CoursePage } from '../features/courses/CoursePage'
import { CoursesPage } from '../features/courses/CoursesPage'
import { SubjectPage } from '../features/courses/SubjectPage'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { ExamPage } from '../features/exams/ExamPage'
import { ExamsPage } from '../features/exams/ExamsPage'
import { ExercisePage } from '../features/exercises/ExercisePage'
import { ModelsPage } from '../features/models/ModelsPage'
import { StatisticsPage } from '../features/progress/StatisticsPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { AttemptPage } from '../features/quiz/AttemptPage'
import { ReviewPage } from '../features/study/ReviewPage'
import { SubjectsPage } from '../features/subjects/SubjectsPage'
import { SortingPage } from '../features/sorting/SortingPage'
import { phone } from '../lib/phone'
import { Layout } from './Layout'

// Le lecteur de PDF et les dessins sont lourds : ils ne se chargent qu'à l'ouverture.
const DocumentPage = lazy(() => import('../features/documents/DocumentPage'))
const AnalysisPage = lazy(() => import('../features/analysis/AnalysisPage'))
const PhoneWelcome = lazy(() => import('../phone/Import').then((m) => ({ default: m.Welcome })))
const VisualPage = lazy(() => import('../features/visuals/VisualPage'))

export function App() {
  const status = useAuthStatus()
  if (status.isPending) return <Loading />
  if (status.isError) return <LoadError error={status.error} retry={() => void status.refetch()} />
  if (!status.data.username && phone) {
    return (
      <Suspense fallback={<Loading />}>
        <PhoneWelcome />
      </Suspense>
    )
  }
  if (!status.data.username) return <AuthPage key={String(status.data.initialized)} initialized={status.data.initialized} />
  return <SignedIn username={status.data.username} />
}

function SignedIn({ username }: { username: string }) {
  const router = useMemo(
    () =>
      createBrowserRouter([
        {
          element: <Layout username={username} />,
          children: [
            {
              errorElement: <Broken />,
              children: [
                { index: true, element: <DashboardPage /> },
                { path: 'matieres', element: <SubjectsPage /> },
                { path: 'matieres/:subjectId', element: <SubjectPage /> },
                { path: 'ranger', element: <SortingPage /> },
                { path: 'cours', element: <CoursesPage /> },
                { path: 'cours/:courseId/:view?', element: <CoursePage /> },
                {
                  path: 'documents/:documentId',
                  element: (
                    <Suspense fallback={<Loading />}>
                      <DocumentPage />
                    </Suspense>
                  ),
                },
                {
                  path: 'documents/:documentId/analyse',
                  element: (
                    <Suspense fallback={<Loading />}>
                      <AnalysisPage />
                    </Suspense>
                  ),
                },
                { path: 'qcm/:attemptId', element: <AttemptPage /> },
                { path: 'exercices/:exerciseId', element: <ExercisePage /> },
                {
                  path: 'visuels/:visualId',
                  element: (
                    <Suspense fallback={<Loading />}>
                      <VisualPage />
                    </Suspense>
                  ),
                },
                { path: 'revisions', element: <ReviewPage /> },
                { path: 'examens', element: <ExamsPage /> },
                { path: 'examens/:examId', element: <ExamPage /> },
                { path: 'statistiques', element: <StatisticsPage /> },
                { path: 'assistant/:conversationId?', element: <AssistantPage /> },
                { path: 'parametres/modeles', element: <ModelsPage /> },
                { path: 'parametres/ia-en-ligne', element: <CloudPage /> },
                { path: 'parametres', element: <SettingsPage /> },
                { path: '*', element: <NotFound /> },
              ],
            },
          ],
        },
      ]),
    [username],
  )
  return <RouterProvider router={router} />
}

/** Écran cassé, le plus souvent parce qu’une mise à jour a remplacé les fichiers d’un onglet resté ouvert. */
function Broken() {
  return (
    <Page title="Cette page ne s’affiche pas">
      <div role="alert" className="space-y-4">
        <p>StudyHub vient peut-être d’être mis à jour. Recharge la page pour continuer : ce qui est enregistré est conservé.</p>
        <Button onClick={() => window.location.reload()}>Recharger la page</Button>
      </div>
    </Page>
  )
}

function NotFound() {
  return (
    <Page title="Page introuvable">
      <Link to="/matieres" className="text-primary underline underline-offset-4">
        Retourner à mes matières
      </Link>
    </Page>
  )
}
