/**
 * In-process PostgreSQL (PGlite) harness for tests.
 *
 * It emulates the parts of the Amplify Gen 3 backend that our SQL depends on:
 *   - roles `anon` and `authenticated`
 *   - schema `auth` with `auth.uid()` reading `request.jwt.claim.sub`
 *   - `public` schema as shipped by migrations/
 *
 * Each call opens an in-memory database, runs the real migrations, and returns
 * small helpers to act as an anonymous visitor or as a signed-in user.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const MIGRATIONS = path.join(ROOT, 'migrations')
export const SCHEMA_FILE = '20261224000001_schema.sql'
export const CATALOG_FILE = '20261224000002_catalog.sql'
export const AUTH_BOOTSTRAP = `
  create schema auth;
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema auth to anon, authenticated;
  create function auth.uid() returns text language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')
  $$;
  grant execute on function auth.uid() to anon, authenticated;
`

export type Role = 'anon' | 'authenticated'

export interface Actor {
  asAnon<T>(fn: () => Promise<T>): Promise<T>
  asUser<T>(userId: string, fn: () => Promise<T>): Promise<T>
}

export interface TestDb extends Actor {
  db: PGlite
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
  exec(sql: string): Promise<void>
  close(): Promise<void>
}

export interface OpenDbOptions {
  /** Load the generated catalog migration too (2,136 kanji + vocabulary + kana). */
  catalog?: boolean
}

export async function openDb(options: OpenDbOptions = {}): Promise<TestDb> {
  const db = new PGlite()
  await db.exec(AUTH_BOOTSTRAP)
  await db.exec(fs.readFileSync(path.join(MIGRATIONS, SCHEMA_FILE), 'utf8'))
  if (options.catalog) {
    await db.exec(fs.readFileSync(path.join(MIGRATIONS, CATALOG_FILE), 'utf8'))
  }

  async function setActor(role: Role, userId?: string): Promise<void> {
    await db.exec('reset role')
    if (role === 'authenticated') {
      if (!userId) throw new Error('authenticated actor needs a user id')
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId])
      await db.exec('set role authenticated')
    } else {
      await db.query("select set_config('request.jwt.claim.sub', '', false)")
      await db.exec('set role anon')
    }
  }

  async function resetActor(): Promise<void> {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
  }

  return {
    db,
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
      const result = await db.query<T>(sql, params)
      return result.rows
    },
    async exec(sql: string): Promise<void> {
      await db.exec(sql)
    },
    async asAnon<T>(fn: () => Promise<T>): Promise<T> {
      await setActor('anon')
      try {
        return await fn()
      } finally {
        await resetActor()
      }
    },
    async asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
      await setActor('authenticated', userId)
      try {
        return await fn()
      } finally {
        await resetActor()
      }
    },
    async close(): Promise<void> {
      await resetActor()
      await db.close()
    },
  }
}

/** Question-mark placeholders are not used here: helpers always pass $1..$n. */
export async function scalar<T = unknown>(
  db: PGlite,
  sql: string,
  params?: unknown[],
): Promise<T> {
  const result = await db.query<T>(sql, params)
  const row = result.rows[0] as Record<string, unknown> | undefined
  if (!row) return undefined as T
  return Object.values(row)[0] as T
}
