'use client'

/**
 * Session state over the Amplify backend auth client (Better Auth under the
 * hood). The backend owns passwords; this app never stores credentials.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { AuthUser } from '@aws-amplifygen3/backend-client-js'
import { backendConfig, getBackend } from '@/lib/backend'

interface AuthContextValue {
  configured: boolean
  ready: boolean
  user: AuthUser | null
  /** Re-read the session after sign-in; returns the signed-in user or null. */
  refresh: () => Promise<AuthUser | null>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const configured = backendConfig().configured
  const [ready, setReady] = useState(false)
  const [user, setUser] = useState<AuthUser | null>(null)

  useEffect(() => {
    let cancelled = false
    if (!configured) {
      setReady(true)
      return
    }
    ;(async () => {
      let next: AuthUser | null = null
      try {
        const { data } = await getBackend().auth.getSession()
        next = data.session?.user ?? null
      } catch {
        next = null
      }
      if (cancelled) return
      setUser(next)
      setReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [configured])

  const refresh = useCallback(async (): Promise<AuthUser | null> => {
    if (!configured) return null
    try {
      const { data } = await getBackend().auth.getSession()
      const next = data.session?.user ?? null
      setUser(next)
      return next
    } catch {
      setUser(null)
      return null
    } finally {
      setReady(true)
    }
  }, [configured])

  const signOut = useCallback(async (): Promise<void> => {
    if (!configured) return
    try {
      await getBackend().auth.signOut()
    } catch {
      // Clear local state even if the network call failed.
    }
    setUser(null)
  }, [configured])

  const value = useMemo(
    () => ({ configured, ready, user, refresh, signOut }),
    [configured, ready, user, refresh, signOut],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return context
}
