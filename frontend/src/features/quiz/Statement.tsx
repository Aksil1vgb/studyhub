import { CODE } from './quiz'

/** Énoncé en texte simple, avec son code à part. Le code est affiché tel quel, jamais exécuté. */
export function Statement({ children }: { children: string }) {
  // Une balise code en bloc reste permise dans une légende ou un titre, contrairement à pre.
  return children.split(CODE).map((part, index) =>
    index % 2 ? (
      <code key={index} className="my-3 block rounded-md bg-panel p-3 font-mono text-base leading-relaxed font-normal whitespace-pre-wrap wrap-anywhere">
        {part}
      </code>
    ) : (
      part && <span key={index}>{part}</span>
    ),
  )
}
