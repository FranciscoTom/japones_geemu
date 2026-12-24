'use client'

import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { useAuth } from '@/components/auth-provider'
import { BackendSetupNotice } from '@/components/require-auth'
import { Notice } from '@/components/ui'
import { getBackend } from '@/lib/backend'
import { authErrorMessage } from '@/lib/format'

export default function RecoverPage() {
  const { configured } = useAuth()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const cleanEmail = email.trim()
    if (!cleanEmail) {
      setError('Escribe tu correo electrónico.')
      return
    }
    setBusy(true)
    try {
      const { error: resetError } = await getBackend().auth.requestPasswordReset({
        email: cleanEmail,
        redirectTo: `${window.location.origin}/restablecer`,
      })
      if (resetError) {
        setError(authErrorMessage(resetError, 'No se pudo enviar el correo de recuperación.'))
        return
      }
      setSent(true)
    } catch (caught) {
      setError(authErrorMessage(caught, 'No se pudo conectar con el servidor.'))
    } finally {
      setBusy(false)
    }
  }

  if (!configured) return <BackendSetupNotice />

  return (
    <>
      <h1>Recuperar contraseña</h1>
      {sent ? (
        <>
          <Notice tone="ok">
            Si existe una cuenta con ese correo, recibirás un enlace para restablecer la contraseña.
            En local, el correo llega a Mailpit (ver README).
          </Notice>
          <p>
            <Link className="btn" href="/entrar">
              Volver a Entrar
            </Link>
          </p>
        </>
      ) : (
        <>
          <p className="muted">
            Escribe el correo de tu cuenta y te enviaremos un enlace para elegir una contraseña
            nueva.
          </p>
          <form className="form" onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label htmlFor="recover-email">Correo electrónico</label>
              <input
                id="recover-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={busy}
                required
              />
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Enviando…' : 'Enviar enlace'}
            </button>
          </form>
          <div className="auth-links">
            <Link href="/entrar">Volver a Entrar</Link>
          </div>
        </>
      )}
    </>
  )
}
