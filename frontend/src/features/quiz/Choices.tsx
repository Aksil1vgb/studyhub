import type { QuizItem } from '../../lib/types'
import { Statement } from './Statement'

interface Props {
  item: Pick<QuizItem, 'statement' | 'multiple' | 'choices'>
  /** Rangs cochés. */
  chosen: number[]
  onChange: (chosen: number[]) => void
}

/** Énoncé d'une question et ses choix à cocher. */
export function Choices({ item, chosen, onChange }: Props) {
  return (
    <fieldset>
      <legend className="mb-2 text-xl leading-snug font-semibold whitespace-pre-wrap wrap-anywhere">
        <Statement>{item.statement}</Statement>
      </legend>
      <p className="mb-4 text-soft">{item.multiple ? 'Plusieurs choix sont justes : il faut tous les trouver.' : 'Un seul choix est juste.'}</p>
      <div className="space-y-2">
        {item.choices.map(({ text }, index) => (
          <label
            key={index}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-line px-4 py-2.5 hover:bg-hover has-checked:border-primary has-checked:bg-hover"
          >
            <input
              type={item.multiple ? 'checkbox' : 'radio'}
              name="choix"
              checked={chosen.includes(index)}
              onChange={(event) => onChange(!item.multiple ? [index] : event.target.checked ? [...chosen, index] : chosen.filter((c) => c !== index))}
              className="size-5 shrink-0 accent-primary"
            />
            <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
