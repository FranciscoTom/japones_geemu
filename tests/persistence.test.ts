import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, describe, expect, it } from 'vitest'
import { reviewFsrs } from '../lib/fsrs'
import { AUTH_BOOTSTRAP, MIGRATIONS, SCHEMA_FILE } from './helpers/db'
import type { FsrsSnapshot } from '../lib/types'

const U1 = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const T0 = new Date('2026-12-24T12:00:00.000Z')
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'japo-persistence-'))

const CALL_ATTEMPT = `select * from public.record_attempt(
  $1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::boolean, $8::integer,
  $9::timestamptz, $10::double precision, $11::double precision, $12::double precision,
  $13::double precision, $14::integer, $15::integer, $16::integer, $17::smallint, $18::timestamptz
)`

async function actAs(db: PGlite, userId: string | null): Promise<void> {
  await db.exec('reset role')
  if (userId) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId])
    await db.exec('set role authenticated')
  } else {
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
    await db.exec('set role anon')
  }
}

async function createSession(db: PGlite): Promise<string> {
  const result = await db.query<{ id: string }>(
    "insert into public.game_sessions (mode, item_type) values ('repaso', 'mixto') returning id",
  )
  return result.rows[0].id
}

async function recordAttempt(
  db: PGlite,
  sessionId: string,
  itemType: string,
  itemId: string,
  correct: boolean,
  submitted: string,
  snapshot: FsrsSnapshot,
): Promise<{ log_id: number | string; counted: boolean }> {
  const result = await db.query<{ log_id: number | string; counted: boolean }>(CALL_ATTEMPT, [
    sessionId,
    itemType,
    itemId,
    itemId,
    '',
    submitted,
    correct,
    1000,
    snapshot.due,
    snapshot.stability,
    snapshot.difficulty,
    snapshot.elapsed_days,
    snapshot.scheduled_days,
    snapshot.learning_steps,
    snapshot.reps,
    snapshot.lapses,
    snapshot.state,
    snapshot.last_review,
  ])
  return result.rows[0]
}

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

describe('persistent progress across database restarts', () => {
  const wrongFirst = reviewFsrs(null, false, T0)
  const correctLater = reviewFsrs(wrongFirst, true, new Date(T0.getTime() + 10 * 60_000))

  it('keeps sessions, logs and FSRS progress after closing and reopening PostgreSQL', async () => {
    // ---- First run: create schema, play a session as U1, close -------------
    let db = new PGlite(dataDir)
    await db.exec(AUTH_BOOTSTRAP)
    await db.exec(fs.readFileSync(path.join(MIGRATIONS, SCHEMA_FILE), 'utf8'))

    let firstSession = ''
    await actAs(db, U1)
    firstSession = await createSession(db)
    const first = await recordAttempt(db, firstSession, 'kanji', '水', false, 'sui', wrongFirst)
    expect(first.counted).toBe(true)
    await db.query(
      `update public.game_sessions
         set status = 'completada', total_answers = 1, correct_answers = 0, wrong_answers = 1,
             unique_items = 1, elapsed_seconds = 12, remaining_seconds = 60,
             ended_at = started_at + interval '12 seconds'
       where id = $1`,
      [firstSession],
    )
    await db.close()

    // ---- Second run: reopen the same data directory ------------------------
    db = new PGlite(dataDir)
    await actAs(db, U1)
    const progress = await db.query<Record<string, unknown>>(
      "select * from public.user_progress where item_type = 'kanji' and item_id = '水'",
    )
    expect(progress.rows).toHaveLength(1)
    expect(Number(progress.rows[0].reps)).toBe(1)
    expect(Number(progress.rows[0].state)).toBe(1)
    expect(Number(progress.rows[0].wrong_count)).toBe(1)
    expect(Number(progress.rows[0].correct_count)).toBe(0)
    expect(new Date(progress.rows[0].due as string | Date).toISOString()).toBe(wrongFirst.due)
    expect(Number(progress.rows[0].learning_steps)).toBe(wrongFirst.learning_steps)

    const sessions = await db.query<{ id: string; status: string; total_answers: number }>(
      'select id, status, total_answers from public.game_sessions',
    )
    expect(sessions.rows).toEqual([{ id: firstSession, status: 'completada', total_answers: 1 }])
    const logs = await db.query<{ n: number }>('select count(*)::int as n from public.review_logs')
    expect(logs.rows[0].n).toBe(1)

    // Another user still sees nothing after the restart.
    await actAs(db, U2)
    const u2Progress = await db.query('select * from public.user_progress')
    expect(u2Progress.rows).toEqual([])
    await expect(
      recordAttempt(db, firstSession, 'kanji', '水', true, 'mizu', correctLater),
    ).rejects.toThrow(/game session not found/)

    // U1 plays a second session against the persisted card.
    await actAs(db, U1)
    const secondSession = await createSession(db)
    expect(secondSession).not.toBe(firstSession)
    const second = await recordAttempt(db, secondSession, 'kanji', '水', true, 'mizu', correctLater)
    expect(second.counted).toBe(true)
    await db.close()

    // ---- Third run: both reviews survived -----------------------------------
    db = new PGlite(dataDir)
    await actAs(db, U1)
    const finalProgress = await db.query<Record<string, unknown>>(
      "select * from public.user_progress where item_type = 'kanji' and item_id = '水'",
    )
    expect(finalProgress.rows).toHaveLength(1)
    const row = finalProgress.rows[0]
    expect(Number(row.reps)).toBe(2)
    // Good after Again keeps the card in Learning at the next learning step.
    expect(Number(row.state)).toBe(correctLater.state)
    expect(Number(row.state)).toBe(1)
    expect(Number(row.scheduled_days)).toBe(correctLater.scheduled_days)
    expect(Number(row.correct_count)).toBe(1)
    expect(Number(row.wrong_count)).toBe(1)
    expect(new Date(row.due as string | Date).toISOString()).toBe(correctLater.due)
    expect(Number(row.stability)).toBeCloseTo(correctLater.stability, 10)
    expect(Number(row.difficulty)).toBeCloseTo(correctLater.difficulty, 10)

    const allLogs = await db.query<{ counted: boolean; correct: boolean; item_id: string }>(
      'select counted_for_fsrs as counted, correct, item_id from public.review_logs order by id',
    )
    expect(allLogs.rows).toEqual([
      { counted: true, correct: false, item_id: '水' },
      { counted: true, correct: true, item_id: '水' },
    ])
    const sessionRows = await db.query<{ status: string }>(
      'select status from public.game_sessions order by started_at, id',
    )
    expect(sessionRows.rows.some((session) => session.status === 'completada')).toBe(true)

    await db.close()
  })

  it('the catalog migration also survives a reopen and loads exactly 2,136 kanji', async () => {
    const writeDb = new PGlite(dataDir)
    await writeDb.exec(fs.readFileSync(path.join(MIGRATIONS, '20261224000002_catalog.sql'), 'utf8'))
    await writeDb.close()

    const check = new PGlite(dataDir)
    try {
      const counts = await check.query<{ kanji: number; vocab: number; kana: number }>(`
        select
          (select count(*)::int from public.kanji) as kanji,
          (select count(*)::int from public.vocabulary) as vocab,
          (select count(*)::int from public.kana) as kana
      `)
      expect(counts.rows[0]).toEqual({ kanji: 2136, vocab: 5058, kana: 208 })
    } finally {
      await check.close()
    }
  })
})
