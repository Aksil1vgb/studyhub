import { Link, useParams } from 'react-router'
import { LoadError, Loading, Page } from '../../components/Page'
import { ExamResult } from './ExamResult'
import { ExamRunning } from './ExamRunning'
import { useExam } from './exams'

export function ExamPage() {
  const { examId = '' } = useParams()
  const exam = useExam(examId)
  if (exam.isPending) return <Loading />
  if (exam.isError) return <LoadError error={exam.error} retry={() => void exam.refetch()} />
  const { title, finishedAt, secondsLeft } = exam.data.summary
  return (
    <Page
      key={examId}
      title={title}
      above={
        <p className="mb-3 text-soft">
          <Link to="/examens" className="underline-offset-4 hover:underline">
            Examens blancs
          </Link>
        </p>
      }
    >
      {finishedAt ? <ExamResult exam={exam.data} /> : <ExamRunning exam={exam.data} deadline={exam.dataUpdatedAt + (secondsLeft ?? 0) * 1000} />}
    </Page>
  )
}
