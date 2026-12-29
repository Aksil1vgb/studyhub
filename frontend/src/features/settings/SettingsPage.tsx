import { useMutation } from '@tanstack/react-query'
import { lazy, Suspense, useState, type SubmitEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/Button'
import { TextField } from '../../components/Field'
import { Loading, Page } from '../../components/Page'
import { api, ApiError, errorMessage } from '../../lib/api'
import { BackupSection } from '../backup/BackupSection'
import { PhoneSection } from '../backup/PhoneSection'
import { applyTheme, readTheme, type ThemeChoice } from '../../lib/theme'
import { phone } from '../../lib/phone'

const PhoneSettings = lazy(() => import('../../phone/Import').then((m) => ({ default: m.PhoneSettings })))

const themes: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: phone ? 'Comme le téléphone' : 'Comme Windows' },
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
]

export function SettingsPage() {
  const [theme, setTheme] = useState(readTheme)
  return (
    <Page title="Paramètres">
      <div className="max-w-md space-y-12">
        <fieldset>
          <legend className="mb-3 text-xl font-semibold">Thème</legend>
          {themes.map(({ value, label }) => (
            <label key={value} className="flex min-h-10 items-center gap-3">
              <input
                type="radio"
                name="theme"
                className="size-4 accent-primary"
                checked={theme === value}
                onChange={() => {
                  setTheme(value)
                  applyTheme(value)
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
        {phone ? (
          <Suspense fallback={<Loading />}>
            <PhoneSettings />
          </Suspense>
        ) : (
          <ComputerSettings />
        )}
      </div>
    </Page>
  )
}

function ComputerSettings() {
  return (
    <>
      <section aria-labelledby="ia">
        <h2 id="ia" className="mb-3 text-xl font-semibold">
          Intelligence artificielle
        </h2>
        <p className="mb-3">
          Les modèles fonctionnent sur ton ordinateur. Rien n’est envoyé sur Internet, sauf si tu ajoutes une IA en ligne et que tu autorises un cours.
        </p>
        <ul className="space-y-2">
          <li>
            <Link to="/parametres/modeles" className="text-primary underline underline-offset-4">
              Choisir et comparer les modèles
            </Link>
          </li>
          <li>
            <Link to="/parametres/ia-en-ligne" className="text-primary underline underline-offset-4">
              IA en ligne, facultative
            </Link>
          </li>
        </ul>
      </section>
      <BackupSection />
      <PhoneSection />
      <PasswordForm />
    </>
  )
}

function PasswordForm() {
  const [input, setInput] = useState({ currentPassword: '', newPassword: '' })
  const change = useMutation({
    mutationFn: () => api('PUT', '/auth/password', input),
    onSuccess: () => setInput({ currentPassword: '', newPassword: '' }),
  })
  const fields = change.error instanceof ApiError ? change.error.fields : {}

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    change.mutate()
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <h2 className="text-xl font-semibold">Mot de passe</h2>
      <TextField
        label="Mot de passe actuel"
        type="password"
        autoComplete="current-password"
        value={input.currentPassword}
        error={fields.currentPassword}
        onChange={(e) => setInput({ ...input, currentPassword: e.target.value })}
      />
      <TextField
        label="Nouveau mot de passe"
        type="password"
        autoComplete="new-password"
        hint="Au moins 8 caractères."
        value={input.newPassword}
        error={fields.newPassword}
        onChange={(e) => setInput({ ...input, newPassword: e.target.value })}
      />
      <div role="status">{change.isSuccess && <p>Mot de passe changé.</p>}</div>
      {change.isError && (
        <p role="alert" className="text-danger">
          {errorMessage(change.error)}
        </p>
      )}
      <Button type="submit" disabled={change.isPending}>
        Changer le mot de passe
      </Button>
    </form>
  )
}
