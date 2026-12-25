import { useEffect, useId, useRef, type ReactNode, type SubmitEvent } from 'react'
import { errorMessage } from '../lib/api'
import { Button } from './Button'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
}

/** Fenêtre modale : l'élément <dialog> gère lui-même le focus et la touche Échap. */
export function Dialog({ title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-auto max-h-[92dvh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line bg-page p-6 text-ink shadow-2xl"
    >
      <h2 id={titleId} className="mb-5 text-xl font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  )
}

interface FormDialogProps extends Props {
  submitLabel: string
  pending: boolean
  error: unknown
  /** Bouton de validation signalé comme destructeur. */
  danger?: boolean
  onSubmit: () => void
}

export function FormDialog({ submitLabel, pending, error, danger, onSubmit, children, ...dialog }: FormDialogProps) {
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!pending) onSubmit()
  }
  return (
    <Dialog {...dialog}>
      <form onSubmit={submit} noValidate className="space-y-5">
        {children}
        {error != null && (
          <p role="alert" className="text-danger">
            {errorMessage(error)}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={dialog.onClose}>Annuler</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={pending}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
