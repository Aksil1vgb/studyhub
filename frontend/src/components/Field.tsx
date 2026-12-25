import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'

const control =
  'w-full rounded-md border border-field bg-page px-3 py-2 text-ink placeholder:text-soft aria-invalid:border-danger'

interface Common {
  label: string
  hint?: string
  error?: string
}

function Wrapper({ id, label, hint, error, children }: Common & { id: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      {children}
      {(error ?? hint) && (
        <p id={`${id}-note`} className={`text-sm ${error ? 'text-danger' : 'text-soft'}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

function describe(id: string, { hint, error }: Common) {
  return { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': (error ?? hint) ? `${id}-note` : undefined }
}

export function TextField({ label, hint, error, ...props }: Common & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  const common = { label, hint, error }
  return (
    <Wrapper id={id} {...common}>
      <input {...props} {...describe(id, common)} className={control} />
    </Wrapper>
  )
}

export function TextArea({ label, hint, error, ...props }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId()
  const common = { label, hint, error }
  return (
    <Wrapper id={id} {...common}>
      <textarea rows={3} {...props} {...describe(id, common)} className={control} />
    </Wrapper>
  )
}

export function SelectField({ label, hint, error, ...props }: Common & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId()
  const common = { label, hint, error }
  return (
    <Wrapper id={id} {...common}>
      <select {...props} {...describe(id, common)} className={`${control} min-h-10`} />
    </Wrapper>
  )
}
