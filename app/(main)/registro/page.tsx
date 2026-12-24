'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '@/components/auth-provider'
import { BackendSetupNotice } from '@/components/require-auth'
import { Notice } from '@/components/ui'
import { getBackend } from '@/lib/backend'
import { authErrorMessage } from '@/lib/format'

const MIN_PASSWORD_LENGTH = 8

export default function RegisterPage() {
  const { configured, ready, user, refresh } = useAuth()
  const router = useRouter()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [noSession, setNoSession] = useState(false)

  useEffect(() => {
    if (configured && ready && user) router.replace('/')
  }, [configured, ready, user, router])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const cleanName = name.trim()
    const cleanEmail = email.trim()
    if (!cleanName) {
      setError('Escribe tu nombre.')
      return
    }
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      setError('Escribe un correo electrónico válido.')
      return
    }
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
      const { error: signUpError } = await getBackend().auth.signUp.email({
        email: cleanEmail,
        password,
        name: cleanName,
        callbackURL: `${window.location.origin}/`,
      })
      if (signUpError) {
        setError(authErrorMessage(signUpError, 'No se pudo crear la cuenta.'))
        return
      }
      const nextUser = await refresh()
      if (nextUser) {
        router.replace('/')
      } else {
        setNoSession(true)
      }
    } catch (caught) {
      setError(authErrorMessage(caught, 'No se pudo conectar con el servidor.'))
    } finally {
      setBusy(false)
    }
  }

  if (!configured) return <BackendSetupNotice />

  if (noSession) {
    return (
      <>
        <h1>Crear cuenta</h1>
        <Notice tone="ok">
          Cuenta creada. Si el backend exige verificar el correo, revisa tu bandeja de entrada antes
          de entrar.
        </Notice>
        <p>
          <Link className="btn" href="/entrar">
            Ir a Entrar
          </Link>
        </p>
      </>
    )
  }

  if (!ready || user) return <p className="muted">Cargando…</p>

  return (
    <>
      <h1>Crear cuenta</h1>
      <p className="muted">
        La cuenta guarda tu progreso FSRS en el backend. La contraseña se gestiona allí; esta
        aplicación no la almacena.
      </p>
      <form className="form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="register-name">Nombre</label>
          <input
            id="register-name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="register-email">Correo electrónico</label>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="register-password">Contraseña (mínimo 8 caracteres)</label>
          <input
            id="register-password"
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
          <label htmlFor="register-repeat">Repite la contraseña</label>
          <input
            id="register-repeat"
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
          {busy ? 'Creando cuenta…' : 'Crear cuenta'}
        </button>
      </form>
      <div className="auth-links">
        <Link href="/entrar">Ya tengo cuenta: entrar</Link>
      </div>
    </>
  )
}
