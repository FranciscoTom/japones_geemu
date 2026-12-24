'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '@/components/auth-provider'
import { BackendSetupNotice } from '@/components/require-auth'
import { getBackend } from '@/lib/backend'
import { authErrorMessage } from '@/lib/format'

export default function LoginPage() {
  const { configured, ready, user, refresh } = useAuth()
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [googleEnabled, setGoogleEnabled] = useState(false)
  const [methodsChecked, setMethodsChecked] = useState(false)
  const [googleHelpRequested, setGoogleHelpRequested] = useState(false)

  useEffect(() => {
    if (configured && ready && user) router.replace('/')
  }, [configured, ready, user, router])

  // Ask the backend which social providers are actually configured.
  useEffect(() => {
    if (!configured) return
    let cancelled = false
    getBackend()
      .auth.getMethods()
      .then(({ data }) => {
        if (cancelled) return
        setGoogleEnabled(Boolean(data?.social?.some((provider) => provider.id === 'google')))
        setMethodsChecked(true)
      })
      .catch(() => {
        if (!cancelled) setMethodsChecked(true)
      })
    return () => {
      cancelled = true
    }
  }, [configured])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const cleanEmail = email.trim()
    if (!cleanEmail || !password) {
      setError('Escribe tu correo y tu contraseña.')
      return
    }
    setBusy(true)
    try {
      const { error: signInError } = await getBackend().auth.signIn.email({
        email: cleanEmail,
        password,
      })
      if (signInError) {
        setError(authErrorMessage(signInError, 'No se pudo iniciar sesión.'))
        return
      }
      const nextUser = await refresh()
      if (!nextUser) {
        setError('No se pudo leer la sesión después de entrar. Inténtalo de nuevo.')
        return
      }
      router.replace('/')
    } catch (caught) {
      setError(authErrorMessage(caught, 'No se pudo conectar con el servidor.'))
    } finally {
      setBusy(false)
    }
  }

  async function handleGoogle() {
    setError('')
    if (!googleEnabled) {
      setGoogleHelpRequested(true)
      return
    }
    setBusy(true)
    try {
      const { data, error: socialError } = await getBackend().auth.signIn.social({
        provider: 'google',
        callbackURL: `${window.location.origin}/`,
      })
      if (socialError) {
        setError(authErrorMessage(socialError, 'No se pudo iniciar sesión con Google.'))
        setBusy(false)
        return
      }
      if (data?.url) {
        window.location.assign(data.url)
        return
      }
      setError('Google no devolvió una URL de autorización.')
      setBusy(false)
    } catch (caught) {
      setError(authErrorMessage(caught, 'No se pudo conectar con el servidor.'))
      setBusy(false)
    }
  }

  if (!configured) return <BackendSetupNotice />
  if (!ready || user) return <p className="muted">Cargando…</p>

  const showGoogleHelp = !googleEnabled && (methodsChecked || googleHelpRequested)

  return (
    <>
      <h1>Entrar</h1>

      <form className="form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="login-email">Correo electrónico</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="login-password">Contraseña</label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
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
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>

      <p className="or">o</p>

      <div className="google-block">
        <button type="button" className="btn" onClick={handleGoogle} disabled={busy}>
          Continuar con Google
        </button>
        {showGoogleHelp && (
          <div className="google-help">
            <strong>Google no está configurado en este backend.</strong> La contraseña sigue
            funcionando. Para activar Google:
            <ol>
              <li>
                En <code>amplify.jsonc</code>, dentro de <code>backend.auth</code>, añade{' '}
                <code>socialProviders.google</code> con tu <code>clientId</code> real de Google
                Cloud y{' '}
                <code>{'clientSecret: "${env:GOOGLE_CLIENT_SECRET}"'}</code> (solo la referencia;
                el secreto nunca se escribe ahí).
              </li>
              <li>
                Registra en Google Cloud la URI de redirección{' '}
                <code>&lt;URL del backend&gt;/auth/callback/google</code> (en local,{' '}
                <code>http://localhost:3001/auth/callback/google</code>).
              </li>
              <li>
                Define <code>GOOGLE_CLIENT_SECRET</code> en <code>.secrets/client_secrets.env</code>{' '}
                para local, o guárdalo para AWS con{' '}
                <code>
                  printf %s &quot;$GOOGLE_CLIENT_SECRET&quot; | aws amplifygen3 var set
                  GOOGLE_CLIENT_SECRET --secret --scope BACKEND --env preview
                </code>{' '}
                (o <code>--env production</code>).
              </li>
              <li>
                Reinicia <code>aws amplifygen3 local run</code> o vuelve a desplegar y recarga esta
                página. El README incluye el ejemplo completo.
              </li>
            </ol>
          </div>
        )}
      </div>

      <div className="auth-links">
        <Link href="/registro">Crear una cuenta</Link>
        <Link href="/recuperar">He olvidado mi contraseña</Link>
      </div>
    </>
  )
}
