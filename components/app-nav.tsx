'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from './auth-provider'

/** Shared header with the few navigation links; not shown during a game. */
export function AppNav() {
  const { configured, ready, user, signOut } = useAuth()
  const router = useRouter()
  const signedIn = configured && ready && !!user

  async function handleSignOut() {
    await signOut()
    router.replace('/entrar')
  }

  return (
    <header className="topbar">
      <Link href={signedIn ? '/' : '/entrar'} className="brand">
        Jōyō <span lang="ja">常用</span>
      </Link>
      <nav className="nav" aria-label="Navegación principal">
        {signedIn ? (
          <>
            <Link href="/">Inicio</Link>
            <Link href="/estudiar">Aprender</Link>
            <Link href="/kana">Kana</Link>
            <Link href="/progreso">Progreso</Link>
            <button type="button" className="link-button" onClick={handleSignOut}>
              Salir
            </button>
          </>
        ) : configured ? (
          <>
            <Link href="/entrar">Entrar</Link>
            <Link href="/registro">Crear cuenta</Link>
          </>
        ) : null}
      </nav>
    </header>
  )
}
