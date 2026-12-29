import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { errorMessage } from '../../lib/api'
import { count, dateTime, decimal } from '../../lib/format'
import type { Exam, ExamItem } from '../../lib/types'
import { reflow } from '../analysis/analysis'
import { resultLabel, results } from '../exercises/exercises'
import { Solution, Text } from '../exercises/Solution'
import { skillLabel } from '../progress/progress'
import { Rate } from '../progress/Rate'
import { Correction } from '../quiz/Correction'
import { levelLabel } from '../quiz/quiz'
import { Statement } from '../quiz/Statement'
import { SourceDetails } from '../study/SourceDetails'
import { useEvaluate } from './exams'

const missed = ({ question, result }: ExamItem) => (question ? !question.correct : result !== 'SOLVED')

/** Note, analyse et correction. Uniquement des points réellement obtenus. */
export function ExamResult({ exam }: { exam: Exam }) {
  const { summary, points, total, courses, skills, items } = exam
  const [onlyMissed, setOnlyMissed] = useState(false)
  const pending = items.filter((i) => i.exercise && !i.result)
  const weak = courses.filter((c) => c.weak)
  const shown = items.filter((item) => !onlyMissed || missed(item))
  return (
    <div className="max-w-3xl space-y-12">
      <section aria-label="Note">
        {summary.grade === null ? (
          <>
            <p className="text-2xl font-semibold">Il te reste {count(pending.length, 'exercice')} à évaluer</p>
            <p className="mt-2 max-w-prose text-soft">
              Compare ta réponse avec la correction, puis dis si tu as réussi. Ta note s’affichera ensuite. Déjà obtenus : {decimal(points)} sur {total} points.
            </p>
            <p className="mt-3">
              {pending.map((item) => (
                <a key={item.number} href={`#reponse-${item.number}`} className="mr-4 text-primary underline underline-offset-4">
                  Évaluer l’exercice {item.number}
                </a>
              ))}
            </p>
          </>
        ) : (
          <>
            <p className="text-5xl font-semibold tabular-nums">
              {decimal(summary.grade)}
              <span className="text-2xl font-normal text-soft"> sur 20</span>
            </p>
            <p className="mt-2 text-soft">
              {decimal(points)} sur {total} points
            </p>
          </>
        )}
        <p className="mt-1 text-soft">
          {count(summary.answered, 'réponse donnée', 'réponses données')} sur {items.length}, {dateTime(summary.startedAt)}, {summary.minutes} min
        </p>
      </section>

      <section aria-labelledby="analyse">
        <h2 id="analyse" className="mb-4 text-xl font-semibold">
          Analyse
        </h2>
        <div className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
          <div>
            <h3 className="mb-3 font-medium">Par cours</h3>
            <ul className="space-y-3">
              {courses.map((course) => (
                <Rate key={course.courseId ?? course.title} label={course.title} points={course.points} total={course.total} unit="points" />
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-3 font-medium">Par niveau</h3>
            <ul className="space-y-3">
              {skills.map(({ skill, points: obtained, total: possible }) => (
                <Rate key={skill} label={skillLabel(skill)} points={obtained} total={possible} unit="points" />
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section aria-labelledby="conseils">
        <h2 id="conseils" className="mb-2 text-xl font-semibold">
          À réviser
        </h2>
        {weak.length === 0 ? (
          <p className="text-soft">Aucun cours sous 60&nbsp;% des points{pending.length > 0 && ' pour le moment'}.</p>
        ) : (
          <>
            <p className="mb-3 text-soft">Les cours où tu as obtenu moins de 60&nbsp;% des points.</p>
            <ul className="divide-y divide-line">
              {weak.map(({ courseId, title }) => (
                <li key={courseId ?? title} className="py-3">
                  <p className="font-medium">{title}</p>
                  {courseId ? (
                    <p className="flex flex-wrap gap-x-5 gap-y-1">
                      {[
                        ['synthese', 'Relire la synthèse'],
                        ['flashcards', 'Réviser les cartes'],
                        ['qcm', 'S’entraîner au QCM'],
                        ['exercices', 'Refaire des exercices'],
                      ].map(([path, label]) => (
                        <Link key={path} to={`/cours/${courseId}/${path}`} className="text-primary underline underline-offset-4">
                          {label}
                        </Link>
                      ))}
                    </p>
                  ) : (
                    <p className="text-soft">Ce cours a été supprimé depuis.</p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="correction">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="correction" className="text-xl font-semibold">
            Correction
          </h2>
          <label className="flex min-h-10 items-center gap-3">
            <input type="checkbox" checked={onlyMissed} onChange={(event) => setOnlyMissed(event.target.checked)} className="size-5 accent-primary" />
            Seulement mes erreurs ({items.filter(missed).length})
          </label>
        </div>
        {shown.length === 0 && <p className="mt-4 text-soft">Aucune erreur dans cet examen.</p>}
        <ol className="divide-y divide-line">
          {shown.map((item) => (
            <li key={item.number} id={`reponse-${item.number}`} className="scroll-mt-4 py-6">
              <p className="text-sm text-soft">
                {item.question ? `Question ${item.number}, ${levelLabel(item.question.level).toLowerCase()}` : `Exercice ${item.number}`}, {item.course}
              </p>
              <h3 className="mt-1 mb-4 text-lg font-semibold whitespace-pre-wrap wrap-anywhere">
                {item.question ? <Statement>{item.question.statement}</Statement> : item.exercise?.title}
              </h3>
              {item.question ? <Correction item={item.question} /> : <Exercise examId={summary.id} item={item} />}
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}

function Exercise({ examId, item: { number, exercise, answer, result } }: { examId: string; item: ExamItem }) {
  const evaluate = useEvaluate(examId)
  if (!exercise) return null
  return (
    <div className="space-y-6">
      <Text>{reflow(exercise.statement)}</Text>
      {exercise.source && <SourceDetails {...exercise} />}
      <div className="space-y-2 rounded-lg bg-panel p-4">
        <h4 className="font-semibold">Ta réponse</h4>
        {answer.trim() ? <Text>{answer}</Text> : <p className="text-soft">Tu n’as rien écrit ici.</p>}
      </div>
      {exercise.solution && <Solution solution={exercise.solution} />}
      <fieldset>
        <legend className="mb-2 font-medium">{result ? `Ton évaluation : ${resultLabel(result).toLowerCase()}` : 'Comment l’as-tu réussi ?'}</legend>
        <div className="flex flex-wrap gap-2">
          {results.map(({ value, label }) => (
            <Button
              key={value}
              aria-pressed={result === value}
              className="aria-pressed:border-primary aria-pressed:text-primary"
              disabled={evaluate.isPending}
              onClick={() => evaluate.mutate({ number, result: value })}
            >
              {label}
            </Button>
          ))}
        </div>
        {evaluate.isError && (
          <p role="alert" className="mt-3 text-danger">
            {errorMessage(evaluate.error)}
          </p>
        )}
      </fieldset>
    </div>
  )
}
