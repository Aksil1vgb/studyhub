import { Link } from 'react-router'
import { Markdown } from '../../components/Markdown'
import { pageRange } from '../../lib/format'
import type { ExerciseSolution, StudySource } from '../../lib/types'
import { reflow } from '../analysis/analysis'

/** Correction de l'enseignant et explications, avec qui les a écrites. */
export function Solution({ solution: { teacher, solution, method, mistakes, origin } }: { solution: ExerciseSolution }) {
  return (
    <div className="space-y-6">
      {teacher && (
        <div className="space-y-2">
          <h3 className="font-semibold">Correction de l’enseignant</h3>
          <Text>{reflow(teacher.excerpt)}</Text>
          <p className="text-sm text-soft">
            {teacher.title}, {pageRange(teacher)}. <OpenSource source={teacher} />
          </p>
        </div>
      )}
      {solution && (
        <div className="space-y-2">
          <h3 className="font-semibold">{teacher ? 'Explications' : 'Raisonnement détaillé'}</h3>
          {origin === 'AI' ? <Markdown>{solution.replace(/(?<!\n)\n(?!\n)/g, '  \n')}</Markdown> : <Text>{solution}</Text>}
        </div>
      )}
      {method && <Part title="Méthode">{method}</Part>}
      {mistakes && <Part title="Erreurs classiques">{mistakes}</Part>}
      {origin === 'AI' && (
        <p className="text-sm text-soft">
          {teacher
            ? 'Les explications sont rédigées par l’IA d’après cette correction. En cas de désaccord, la correction de l’enseignant fait foi.'
            : 'Rédigé par l’IA, qui a trouvé deux fois ce résultat : cette correction peut quand même contenir une erreur, surtout si l’exercice est inventé. Vérifie les étapes avec ton cours, et modifie-la au besoin.'}
        </p>
      )}
      {origin === 'COMPUTED' && <p className="text-sm text-soft">Calculé par StudyHub, sans IA, avec les mêmes calculs que les visuels.</p>}
      {origin === 'USER' && <p className="text-sm text-soft">Écrit ou modifié par toi.</p>}
    </div>
  )
}

export function OpenSource({ source }: { source: StudySource }) {
  if (!source.documentId) return <>Ce document a été supprimé depuis.</>
  return (
    <Link to={`/documents/${source.documentId}?page=${source.pageStart}`} className="text-primary underline underline-offset-4">
      Ouvrir le document à cette page
    </Link>
  )
}

export const Text = ({ children }: { children: string }) => <div className="max-w-prose whitespace-pre-wrap wrap-anywhere">{children}</div>

function Part({ title, children }: { title: string; children: string }) {
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">{title}</h3>
      <Text>{children}</Text>
    </div>
  )
}
