import { Check } from 'lucide-react'
import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { TextArea, TextField } from '../../components/Field'
import { ApiError } from '../../lib/api'
import type { Subject } from '../../lib/types'
import { COLORS, colorValue, ICONS } from './appearance'
import { useSaveSubject, type SubjectInput } from './subjects'

interface Props {
  subject?: Subject
  onClose: () => void
  onSaved?: (subject: Subject) => void
}

export function SubjectDialog({ subject, onClose, onSaved }: Props) {
  const [input, setInput] = useState<SubjectInput>({
    name: subject?.name ?? '',
    description: subject?.description ?? '',
    color: subject?.color ?? 'bleu',
    icon: subject?.icon ?? 'book-open',
  })
  const save = useSaveSubject(subject?.id)
  const fields = save.error instanceof ApiError ? save.error.fields : {}
  const change = (part: Partial<SubjectInput>) => setInput({ ...input, ...part })

  return (
    <FormDialog
      title={subject ? 'Modifier la matière' : 'Nouvelle matière'}
      submitLabel={subject ? 'Enregistrer' : 'Créer la matière'}
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onSubmit={() =>
        save.mutate(input, {
          onSuccess: (saved) => {
            onClose()
            onSaved?.(saved)
          },
        })
      }
    >
      <TextField label="Nom" maxLength={120} value={input.name} error={fields.name} onChange={(e) => change({ name: e.target.value })} />
      <TextArea
        label="Description (facultative)"
        maxLength={2000}
        value={input.description}
        error={fields.description}
        onChange={(e) => change({ description: e.target.value })}
      />
      <fieldset>
        <legend className="mb-2 font-medium">Couleur</legend>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(COLORS).map(([key, label]) => (
            <label key={key} title={label} className="relative grid size-10 cursor-pointer place-items-center">
              <input
                type="radio"
                name="color"
                aria-label={label}
                checked={input.color === key}
                onChange={() => change({ color: key })}
                className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-full"
              />
              <span className="pointer-events-none grid size-8 place-items-center rounded-full text-page" style={{ background: colorValue(key) }}>
                {input.color === key && <Check size={18} strokeWidth={3} aria-hidden />}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 font-medium">Icône</legend>
        <div className="grid grid-cols-[repeat(auto-fill,2.5rem)] gap-1.5">
          {Object.entries(ICONS).map(([key, { label, Icon }]) => (
            <label key={key} title={label} className="relative grid size-10 cursor-pointer place-items-center">
              <input
                type="radio"
                name="icon"
                aria-label={label}
                checked={input.icon === key}
                onChange={() => change({ icon: key })}
                className="absolute inset-0 size-full cursor-pointer appearance-none rounded-md border border-transparent checked:border-primary checked:bg-hover hover:bg-hover"
              />
              <Icon size={20} aria-hidden className="pointer-events-none relative" />
            </label>
          ))}
        </div>
      </fieldset>
    </FormDialog>
  )
}
