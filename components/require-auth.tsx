'use client'

/**
 * Blocks protected pages until a real session exists. There is no guest mode:
 * signed-out visitors are sent to /entrar and never get a client identity.
 */
import { useRouter } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import { useAuth } from './auth-provider'

export function BackendSetupNotice() {
  return (
    <section className="notice">
      <h1>Backend no configurado</h1>
      <p>
        Faltan <code>AMPLIFY_BACKEND_URL</code> y/o <code>AMPLIFY_BACKEND_PUBLISHABLE_KEY</code>.
        La aplicación no puede iniciar sesión ni guardar progreso sin ellas.
      </p>
      <p>
        En local, ejecuta <code>aws amplifygen3 local run</code> desde la raíz del proyecto: inyecta
        ambas variables al arrancar Next. En AWS, Amplify las inyecta al construir y desplegar.
      </p>
      <p className="muted">Consulta el README para la puesta en marcha completa.</p>
    </section>
  )
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { configured, ready, user } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (configured && ready && !user) router.replace('/entrar')
  }, [configured, ready, user, router])

  if (!configured) return <BackendSetupNotice />
  if (!ready) return <p className="muted">Cargando…</p>
  if (!user) return <p className="muted">Redirigiendo a la entrada…</p>
  return <>{children}</>
}
