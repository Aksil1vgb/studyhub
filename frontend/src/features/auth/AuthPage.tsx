import { useState, type SubmitEvent } from 'react'
import { Button } from '../../components/Button'
import { TextField } from '../../components/Field'
import { ApiError, errorMessage } from '../../lib/api'
import { useSignIn } from './auth'

/** Premier démarrage : création du compte. Ensuite : connexion. */
export function AuthPage({ initialized }: { initialized: boolean }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const signIn = useSignIn(initialized ? '/auth/login' : '/auth/setup')
  const fields = signIn.error instanceof ApiError ? signIn.error.fields : {}

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    signIn.mutate({ username, password })
  }

  return (
    <main className="grid min-h-dvh sm:grid-cols-[minmax(3rem,28%)_1fr]">
      <div className="hidden border-r-2 border-margin bg-panel sm:block" />
      <form onSubmit={submit} noValidate className="flex w-full max-w-md flex-col justify-center gap-5 px-6 py-12 sm:px-12">
        <div className="mb-2 space-y-2">
          <h1 className="text-4xl font-semibold">StudyHub</h1>
          <p className="text-soft">
            {initialized
              ? 'Connecte-toi pour retrouver tes cours.'
              : 'Crée ton compte. Il reste sur cet ordinateur et protège tes cours.'}
          </p>
        </div>
        <TextField
          label="Nom d’utilisateur"
          autoComplete="username"
          autoFocus
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          error={fields.username}
        />
        <TextField
          label="Mot de passe"
          type="password"
          autoComplete={initialized ? 'current-password' : 'new-password'}
          hint={initialized ? undefined : 'Au moins 8 caractères. Note-le : il ne peut pas être récupéré.'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fields.password}
        />
        {signIn.isError && (
          <p role="alert" className="text-danger">
            {errorMessage(signIn.error)}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={signIn.isPending} className="self-start">
          {initialized ? 'Se connecter' : 'Créer mon compte'}
        </Button>
      </form>
    </main>
  )
}
