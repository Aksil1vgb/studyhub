import type { ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  // Un en-tête vide, fréquent en haut à gauche d'un tableau, n'annonce rien à un lecteur d'écran.
  th: ({ children }) => (children ? <th>{children}</th> : <td />),
  // Une image distante préviendrait un site extérieur à chaque ouverture : seul son texte est affiché.
  img: ({ alt }) => <span className="text-soft">[Image{alt && ` : ${alt}`}]</span>,
}

interface Node {
  type: string
  value?: string
  url?: string
  children?: Node[]
}

const PASSAGE = '#passage-'

/** Transforme [S2] en lien interne, sauf dans du code, où `t[S2]` est une case de tableau. */
function remarkCitations() {
  const visit = (node: Node) => {
    node.children = node.children?.flatMap((child): Node[] => {
      visit(child)
      if (child.type !== 'text' || !child.value) return [child]
      return child.value.split(/(\[S\d+\])/).filter(Boolean).map((part) => {
        const number = /^\[S(\d+)\]$/.exec(part)?.[1]
        return number ? { type: 'link', url: PASSAGE + number, children: [{ type: 'text', value: number }] } : { type: 'text', value: part }
      })
    })
  }
  return visit
}

export interface MarkdownProps {
  children: string
  /** Affiche une référence [S2] au passage 2. Sans cette fonction, elle reste du texte. */
  citation?: ((passage: number) => ReactNode) | undefined
}

/** Markdown sans HTML : react-markdown affiche les balises comme du texte, donc aucun script ne peut s'exécuter. */
export default function MarkdownRenderer({ children, citation }: MarkdownProps) {
  const plain = components.a as (props: { href?: string; children?: ReactNode }) => ReactNode
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={citation ? [remarkGfm, remarkCitations] : [remarkGfm]}
        components={
          citation
            ? { ...components, a: ({ href, children }) => (href?.startsWith(PASSAGE) ? citation(Number(href.slice(PASSAGE.length))) : plain({ href, children })) }
            : components
        }
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
