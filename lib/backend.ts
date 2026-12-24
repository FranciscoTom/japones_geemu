/**
 * Lazy Amplify Gen 3 backend client (auth + Data API).
 *
 * AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY are injected by
 * `aws amplifygen3 local run` / Amplify deploys and inlined by next.config.ts.
 * The client is created only in the browser on first use, so prerendering
 * never needs a backend and the deployed build succeeds before env exists.
 */
import { createClient } from '@aws-amplifygen3/backend-client-js'

export interface BackendConfig {
  url: string
  publishableKey: string
  configured: boolean
}

export function backendConfig(): BackendConfig {
  const url = process.env.AMPLIFY_BACKEND_URL ?? ''
  const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ''
  return { url, publishableKey, configured: Boolean(url && publishableKey) }
}

export function isBackendConfigured(): boolean {
  return backendConfig().configured
}

let client: ReturnType<typeof createClient> | null = null

/**
 * Shared browser client. The publishable key only grants the `anon` role; the
 * SDK attaches the signed-in user's bearer token after email or Google login.
 */
export function getBackend(): ReturnType<typeof createClient> {
  const { url, publishableKey, configured } = backendConfig()
  if (!configured) {
    throw new Error(
      'Backend no configurado: faltan AMPLIFY_BACKEND_URL y AMPLIFY_BACKEND_PUBLISHABLE_KEY.',
    )
  }
  if (!client) {
    client = createClient(url, publishableKey, { auth: { locale: 'es' } })
  }
  return client
}
