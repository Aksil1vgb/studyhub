import { useState } from 'react'
import { FormDialog } from '../../components/Dialog'
import { SelectField, TextArea, TextField } from '../../components/Field'
import { ApiError } from '../../lib/api'
import type { Visual } from '../../lib/types'
import { emptyValues, fieldsOf, readConfig, writeConfig, type Values } from './format'
import { kinds, useSaveVisual, type Kind } from './visuals'

interface Props {
  courseId: string
  visual?: Visual
  onClose: () => void
  onSaved?: (id: string) => void
}

export function VisualDialog({ courseId, visual, onClose, onSaved }: Props) {
  const [title, setTitle] = useState(visual?.title ?? '')
  const [note, setNote] = useState(visual?.note ?? '')
  const [kind, setKind] = useState<Kind>(visual?.config.kind ?? 'AUTOMATON')
  const [values, setValues] = useState<Values>(visual ? writeConfig(visual.config) : emptyValues('AUTOMATON'))
  const [unreadable, setUnreadable] = useState<unknown>(null)
  const save = useSaveVisual(courseId, visual?.id)
  const fields = save.error instanceof ApiError ? save.error.fields : {}

  function submit() {
    setUnreadable(null)
    try {
      const config = readConfig(kind, values)
      save.mutate({ title, note, config }, {
        onSuccess: ({ id }) => {
          onClose()
          onSaved?.(id)
        },
      })
    } catch (error) {
      setUnreadable(error)
    }
  }

  return (
    <FormDialog
      title={visual ? 'Modifier le visuel' : 'Nouveau visuel'}
      submitLabel="Enregistrer"
      pending={save.isPending}
      error={unreadable ?? (Object.keys(fields).length ? null : save.error)}
      onClose={onClose}
      onSubmit={submit}
    >
      {!visual && (
        <SelectField
          label="Sorte de visuel"
          value={kind}
          onChange={(event) => {
            const next = event.target.value as Kind
            setKind(next)
            setValues(emptyValues(next))
          }}
        >
          {kinds.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <TextField label="Titre" value={title} error={fields.title} onChange={(event) => setTitle(event.target.value)} />
      {fieldsOf(kind).map(({ name, rows, options, label, hint, placeholder }) => {
        const props = { label, hint, value: values[name] ?? '', onChange: (event: { target: { value: string } }) => setValues({ ...values, [name]: event.target.value }) }
        if (options) {
          return (
            <SelectField key={name} {...props}>
              {options.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          )
        }
        return rows ? <TextArea key={name} rows={rows} placeholder={placeholder} spellCheck={false} {...props} /> : <TextField key={name} placeholder={placeholder} spellCheck={false} {...props} />
      })}
      <TextArea label="Ce qu’il faut observer (facultatif)" value={note} error={fields.note} onChange={(event) => setNote(event.target.value)} />
    </FormDialog>
  )
}
