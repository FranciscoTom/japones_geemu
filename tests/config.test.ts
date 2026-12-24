import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const configText = readFileSync(new URL('../amplify.jsonc', import.meta.url), 'utf8')

describe('Amplify configuration', () => {
  it('keeps amplify.jsonc strict JSON with no comments', () => {
    // The local backend rejects comments inside backend.auth; strict JSON
    // avoids that startup failure with no prefix stripping.
    const config = JSON.parse(configText) as {
      name: string
      deploy: { install: string; build: string; output_directory: string }
    }
    expect(config.name).toBe('japones-juego')
    expect(config.deploy.install).toBe('npm ci')
    expect(config.deploy.build).toBe('npx @aws-amplifygen3/adapter-nextjs')
    expect(config.deploy.output_directory).toBe('.amplify')
  })

  it('enables email and password auth and keeps Google opt-in', () => {
    const config = JSON.parse(configText) as {
      backend: {
        auth: {
          appName: string
          emailAndPassword: unknown
          socialProviders?: unknown
        }
      }
    }
    expect(config.backend.auth.appName).toBe('Joyo - Japones')
    expect(config.backend.auth.emailAndPassword).toEqual({
      enabled: true,
      minPasswordLength: 8,
    })
    // Google is added manually with real credentials and an env reference.
    expect(config.backend.auth.socialProviders).toBeUndefined()
  })
})
