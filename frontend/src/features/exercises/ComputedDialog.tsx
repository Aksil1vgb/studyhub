import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { SelectField } from '../../components/Field'
import { computedKinds } from './computed'
import { useAddComputed } from './exercises'

const groups = [...new Set(computedKinds.map((k) => k.group))]

/** Tire un exercice au hasard, corrigé par calcul, et l'ajoute au cours. */
export function ComputedDialog({ courseId, onClose, onSaved }: { courseId: string; onClose: () => void; onSaved: (id: string) => void }) {
  const [kind, setKind] = useState('')
  const add = useAddComputed(courseId)
  const chosen = computedKinds.find((k) => k.value === kind)
  return (
    <FormDialog
      title="Exercice calculé"
      submitLabel="Créer l’exercice"
      pending={add.isPending}
      error={add.error}
      onClose={onClose}
      onSubmit={() => chosen && add.mutate(chosen.make(Math.random), { onSuccess: ({ id }) => onSaved(id) })}
    >
      <p>StudyHub tire un exemple au hasard et calcule la correction, sans IA. Chaque création donne un nouvel exercice, à toi de choisir un type qui correspond à ce cours.</p>
      <SelectField label="Type d’exercice" required value={kind} onChange={(event) => setKind(event.target.value)}>
        <option value="">Choisis un type</option>
        {groups.map((group) => (
          <optgroup key={group} label={group}>
            {computedKinds
              .filter((k) => k.group === group)
              .map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </optgroup>
        ))}
      </SelectField>
    </FormDialog>
  )
}
