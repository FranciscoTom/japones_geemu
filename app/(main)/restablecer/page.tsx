'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useState, type FormEvent } from 'react'
import { useAuth } from '@/components/auth-provider'
import { BackendSetupNotice } from '@/components/require-auth'
import { Notice } from '@/components/ui'
import { getBackend } from '@/lib/backend'
import { authErrorMessage } from '@/lib/format'

const MIN_PASSWORD_LENGTH = 8

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<p className="muted">Cargando…</p>}>
      <ResetPasswordContent />
    </Suspense>
  )
}

function ResetPasswordContent() {
  const { configured } = useAuth()
  const params = useSearchParams()
  const token = params.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`)
      return
    }
    if (password !== repeat) {
      setError('Las contraseñas no coinciden.')
      return
    }
    setBusy(true)
    try {
      const { error: resetError } = await getBackend().auth.resetPassword({
        token,
        newPassword: password,
      })
      if (resetError) {
        setError(authErrorMessage(resetError, 'No se pudo restablecer la contraseña.'))
        return
      }
      setDone(true)
    } catch (caught) {
      setError(authErrorMessage(caught, 'No se pudo conectar con el servidor.'))
    } finally {
      setBusy(false)
    }
  }

  if (!configured) return <BackendSetupNotice />

  if (!token) {
    return (
      <>
        <h1>Restablecer contraseña</h1>
        <Notice tone="error">
          El enlace no incluye un token de recuperación válido. Solicita uno nuevo.
        </Notice>
        <p>
          <Link className="btn" href="/recuperar">
            Solicitar otro enlace
          </Link>
        </p>
      </>
    )
  }

  if (done) {
    return (
      <>
        <h1>Restablecer contraseña</h1>
        <Notice tone="ok">Contraseña actualizada. Ya puedes entrar con tu nueva contraseña.</Notice>
        <p>
          <Link className="btn btn-primary" href="/entrar">
            Ir a Entrar
          </Link>
        </p>
      </>
    )
  }

  return (
    <>
      <h1>Restablecer contraseña</h1>
      <p className="muted">Elige una contraseña nueva de al menos {MIN_PASSWORD_LENGTH} caracteres.</p>
      <form className="form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="reset-password">Contraseña nueva</label>
          <input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy}
            minLength={MIN_PASSWORD_LENGTH}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="reset-repeat">Repite la contraseña</label>
          <input
            id="reset-repeat"
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
            disabled={busy}
            minLength={MIN_PASSWORD_LENGTH}
            required
          />
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar contraseña'}
        </button>
      </form>
    </>
  )
}
