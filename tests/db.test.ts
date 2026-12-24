import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildFfviSql, parseFfviJson } from '../lib/ffvi-import'
import { reviewFsrs } from '../lib/fsrs'
import { openDb } from './helpers/db'
import type { TestDb } from './helpers/db'
import type { FsrsSnapshot } from '../lib/types'

const U1 = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const T0 = new Date('2026-12-24T12:00:00.000Z')
const DAY = 86_400_000
const MINUTE = 60_000

const CALL_ATTEMPT = `select * from public.record_attempt(
  $1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::boolean, $8::integer,
  $9::timestamptz, $10::double precision, $11::double precision, $12::double precision,
  $13::double precision, $14::integer, $15::integer, $16::integer, $17::smallint, $18::timestamptz
)`

interface AttemptSpec {
  sessionId: string
  itemType: string
  itemId: string
  prompt?: string
  expected?: string
  submitted?: string
  correct: boolean
  responseMs?: number
  fsrs: FsrsSnapshot
}

async function callAttempt(db: TestDb, spec: AttemptSpec): Promise<{ logId: number; counted: boolean }> {
  const rows = await db.query<{ log_id: number | string; counted: boolean }>(CALL_ATTEMPT, [
    spec.sessionId,
    spec.itemType,
    spec.itemId,
    spec.prompt ?? spec.itemId,
    spec.expected ?? '',
    spec.submitted ?? '',
    spec.correct,
    spec.responseMs ?? 1000,
    spec.fsrs.due,
    spec.fsrs.stability,
    spec.fsrs.difficulty,
    spec.fsrs.elapsed_days,
    spec.fsrs.scheduled_days,
    spec.fsrs.learning_steps,
    spec.fsrs.reps,
    spec.fsrs.lapses,
    spec.fsrs.state,
    spec.fsrs.last_review,
  ])
  return { logId: Number(rows[0].log_id), counted: rows[0].counted }
}

async function newSession(db: TestDb, mode = 'repaso', itemType = 'mixto'): Promise<string> {
  const rows = await db.query<{ id: string }>(
    'insert into public.game_sessions (mode, item_type) values ($1, $2) returning id',
    [mode, itemType],
  )
  return rows[0].id
}

async function progressRow(db: TestDb, itemType: string, itemId: string) {
  const rows = await db.query<Record<string, unknown>>(
    'select * from public.user_progress where item_type = $1 and item_id = $2',
    [itemType, itemId],
  )
  expect(rows).toHaveLength(1)
  return rows[0]
}

function iso(value: unknown): string {
  return new Date(value as string | Date).toISOString()
}

function expectFsrs(row: Record<string, unknown>, snapshot: FsrsSnapshot): void {
  expect(iso(row.due)).toBe(snapshot.due)
  expect(Number(row.stability)).toBeCloseTo(snapshot.stability, 10)
  expect(Number(row.difficulty)).toBeCloseTo(snapshot.difficulty, 10)
  expect(Number(row.elapsed_days)).toBeCloseTo(snapshot.elapsed_days, 10)
  expect(Number(row.scheduled_days)).toBeCloseTo(snapshot.scheduled_days, 10)
  expect(Number(row.learning_steps)).toBe(snapshot.learning_steps)
  expect(Number(row.reps)).toBe(snapshot.reps)
  expect(Number(row.lapses)).toBe(snapshot.lapses)
  expect(Number(row.state)).toBe(snapshot.state)
  expect(iso(row.last_review)).toBe(snapshot.last_review)
}

let db: TestDb
let sessionOne = ''
let sessionTwo = ''
let sessionU2 = ''
let snapshotKanjiWrong: FsrsSnapshot
let snapshotKanjiNext: FsrsSnapshot
let snapshotWordFirst: FsrsSnapshot
let snapshotWordSecondIgnored: FsrsSnapshot
let snapshotWordNext: FsrsSnapshot

beforeAll(async () => {
  db = await openDb({ catalog: true })
})

afterAll(async () => {
  await db.close()
})

describe('catalog migration in PostgreSQL (PGlite)', () => {
  it('seeds exactly 2,136 unique kanji, 5,058 vocabulary words and 208 kana', async () => {
    const counts = await db.query<{
      kanji: number
      distinct_kanji: number
      vocab: number
      links: number
      kana: number
      hiragana: number
      katakana: number
      tourism: number
      ffvi: number
    }>(`
      select
        (select count(*)::int from public.kanji) as kanji,
        (select count(distinct id)::int from public.kanji) as distinct_kanji,
        (select count(*)::int from public.vocabulary) as vocab,
        (select count(*)::int from public.kanji_vocabulary) as links,
        (select count(*)::int from public.kana) as kana,
        (select count(*)::int from public.kana where script = 'hiragana') as hiragana,
        (select count(*)::int from public.kana where script = 'katakana') as katakana,
        (select count(*)::int from public.kanji_tags where tag = 'tourism') as tourism,
        (select count(*)::int from public.kanji_tags where tag = 'final-fantasy-vi') as ffvi
    `)
    expect(counts[0]).toEqual({
      kanji: 2136,
      distinct_kanji: 2136,
      vocab: 5058,
      links: 5819,
      kana: 208,
      hiragana: 104,
      katakana: 104,
      tourism: 81,
      ffvi: 0,
    })
  })

  it('stores readings, romaji variants and examples as generated', async () => {
    const kanji = await db.query<{ primary_romaji: string; accepted_romaji: string[]; onyomi: string[]; kunyomi: string[] }>(
      "select primary_romaji, accepted_romaji, onyomi, kunyomi from public.kanji where id = '水'",
    )
    expect(kanji[0].primary_romaji).toBe('mizu')
    expect(kanji[0].accepted_romaji).toEqual(['mizu', 'sui'])
    expect(kanji[0].onyomi).toEqual(['スイ'])
    expect(kanji[0].kunyomi).toEqual(['みず', 'みず-'])

    const word = await db.query<{ reading_kana: string; accepted_romaji: string[] }>(
      "select reading_kana, accepted_romaji from public.vocabulary where id = '水曜日'",
    )
    expect(word[0].reading_kana).toBe('すいようび')
    expect(word[0].accepted_romaji).toEqual(['suiyōbi', 'suiyoubi', 'suiyoobi'])

    const examples = await db.query<{ vocabulary_id: string }>(
      "select vocabulary_id from public.kanji_vocabulary where kanji_id = '水' order by sort_order",
    )
    expect(examples.map((row) => row.vocabulary_id)).toEqual(['水曜日', '水道', '海水浴'])
  })
})

describe('access control for catalog and user tables', () => {
  it('lets an anonymous visitor read the catalog but not write it or touch user data', async () => {
    await db.asAnon(async () => {
      const kanji = await db.query<{ n: number }>('select count(*)::int as n from public.kanji')
      expect(kanji[0].n).toBe(2136)
      const kana = await db.query<{ n: number }>('select count(*)::int as n from public.kana')
      expect(kana[0].n).toBe(208)

      await expect(
        db.query("insert into public.kanji_tags (kanji_id, tag, provenance, sort_order) values ('水', 'tourism', 'x', 9)"),
      ).rejects.toThrow(/permission denied/i)
      await expect(db.query("update public.kanji set primary_romaji = 'x' where id = '水'")).rejects.toThrow(
        /permission denied/i,
      )
      await expect(db.query('delete from public.vocabulary')).rejects.toThrow(/permission denied/i)

      await expect(db.query('select * from public.user_progress')).rejects.toThrow(/permission denied/i)
      await expect(db.query('select * from public.review_logs')).rejects.toThrow(/permission denied/i)
      await expect(db.query('select * from public.game_sessions')).rejects.toThrow(/permission denied/i)
      await expect(
        db.query("insert into public.game_sessions (mode, item_type) values ('repaso', 'mixto')"),
      ).rejects.toThrow(/permission denied/i)
      await expect(
        db.query(CALL_ATTEMPT, [
          '00000000-0000-4000-8000-000000000000',
          'kanji',
          '水',
          '水',
          'mizu',
          'mizu',
          true,
          900,
          new Date().toISOString(),
          1,
          5,
          0,
          0,
          0,
          1,
          0,
          1,
          new Date().toISOString(),
        ]),
      ).rejects.toThrow(/permission denied/i)
    })
  })
})

describe('record_attempt: logging every attempt, updating FSRS once per element and session', () => {
  it('applies only the first answer per element in a session and logs every attempt', async () => {
    snapshotKanjiWrong = reviewFsrs(null, false, T0)
    // A second-attempt snapshot a naive client could send; the database must ignore it.
    const snapshotKanjiSecondIgnored = reviewFsrs(snapshotKanjiWrong, true, new Date(T0.getTime() + 5_000))
    snapshotWordFirst = reviewFsrs(null, true, new Date(T0.getTime() + 10_000))
    snapshotWordSecondIgnored = reviewFsrs(snapshotWordFirst, false, new Date(T0.getTime() + 15_000))

    await db.asUser(U1, async () => {
      sessionOne = await newSession(db, 'repaso', 'mixto')

      const first = await callAttempt(db, {
        sessionId: sessionOne,
        itemType: 'kanji',
        itemId: '水',
        prompt: '水',
        expected: 'mizu',
        submitted: 'sui',
        correct: false,
        responseMs: 1200,
        fsrs: snapshotKanjiWrong,
      })
      expect(first.counted).toBe(true)

      const second = await callAttempt(db, {
        sessionId: sessionOne,
        itemType: 'kanji',
        itemId: '水',
        prompt: '水',
        expected: 'mizu',
        submitted: 'mizu',
        correct: true,
        responseMs: 800,
        fsrs: snapshotKanjiSecondIgnored,
      })
      expect(second.counted).toBe(false)
      expect(second.logId).toBeGreaterThan(first.logId)

      // A compound word is its own element with its own progress row.
      const third = await callAttempt(db, {
        sessionId: sessionOne,
        itemType: 'vocab',
        itemId: '水曜日',
        prompt: '水曜日',
        expected: 'suiyōbi',
        submitted: 'suiyoubi',
        correct: true,
        responseMs: 1500,
        fsrs: snapshotWordFirst,
      })
      expect(third.counted).toBe(true)

      const fourth = await callAttempt(db, {
        sessionId: sessionOne,
        itemType: 'vocab',
        itemId: '水曜日',
        prompt: '水曜日',
        expected: 'suiyōbi',
        submitted: 'suiyobi',
        correct: false,
        responseMs: 900,
        fsrs: snapshotWordSecondIgnored,
      })
      expect(fourth.counted).toBe(false)

      // Progress: 水 reflects only the first (wrong) answer...
      const mizu = await progressRow(db, 'kanji', '水')
      expectFsrs(mizu, snapshotKanjiWrong)
      expect(mizu.correct_count).toBe(0)
      expect(mizu.wrong_count).toBe(1)
      expect(mizu.last_response_ms).toBe(1200)
      expect(mizu.user_id).toBe(U1)

      // ...and 水曜日 only its own first (correct) answer, not the later wrong one.
      const wednesday = await progressRow(db, 'vocab', '水曜日')
      expectFsrs(wednesday, snapshotWordFirst)
      expect(wednesday.correct_count).toBe(1)
      expect(wednesday.wrong_count).toBe(0)
      expect(wednesday.last_response_ms).toBe(1500)
      expect(snapshotWordSecondIgnored.difficulty).toBeGreaterThan(snapshotWordFirst.difficulty)

      // 水 and 水曜日 are two independent rows (plus 水 is not a vocabulary row).
      const all = await db.query<{ item_type: string; item_id: string }>(
        'select item_type, item_id from public.user_progress order by item_type, item_id',
      )
      expect(all).toEqual([
        { item_type: 'kanji', item_id: '水' },
        { item_type: 'vocab', item_id: '水曜日' },
      ])

      // Every attempt is logged; only the first per element & session is counted.
      const logs = await db.query<{
        item_type: string
        item_id: string
        submitted: string
        expected: string
        correct: boolean
        counted_for_fsrs: boolean
        rating: number | null
        response_ms: number
      }>(
        'select item_type, item_id, submitted, expected, correct, counted_for_fsrs, rating, response_ms from public.review_logs order by id',
      )
      expect(logs).toEqual([
        {
          item_type: 'kanji',
          item_id: '水',
          submitted: 'sui',
          expected: 'mizu',
          correct: false,
          counted_for_fsrs: true,
          rating: 1,
          response_ms: 1200,
        },
        {
          item_type: 'kanji',
          item_id: '水',
          submitted: 'mizu',
          expected: 'mizu',
          correct: true,
          counted_for_fsrs: false,
          rating: null,
          response_ms: 800,
        },
        {
          item_type: 'vocab',
          item_id: '水曜日',
          submitted: 'suiyoubi',
          expected: 'suiyōbi',
          correct: true,
          counted_for_fsrs: true,
          rating: 3,
          response_ms: 1500,
        },
        {
          item_type: 'vocab',
          item_id: '水曜日',
          submitted: 'suiyobi',
          expected: 'suiyōbi',
          correct: false,
          counted_for_fsrs: false,
          rating: null,
          response_ms: 900,
        },
      ])
    })
  })

  it('persists attempts within the session and updates progress only from the first one', async () => {
    // Verified from a fresh statement after the first test's connection state was reset.
    const u1Rows = await db.query<{ user_id: string; item_type: string; item_id: string; correct_count: number; wrong_count: number }>(
      'select user_id, item_type, item_id, correct_count, wrong_count from public.user_progress order by item_type, item_id',
    )
    expect(u1Rows).toEqual([
      { user_id: U1, item_type: 'kanji', item_id: '水', correct_count: 0, wrong_count: 1 },
      { user_id: U1, item_type: 'vocab', item_id: '水曜日', correct_count: 1, wrong_count: 0 },
    ])
  })

  it('round-trips the FSRS snapshot fields exactly as PostgreSQL stores them', async () => {
    const triggers = await db.query<Record<string, unknown>>(
      "select * from public.user_progress where item_type = 'kanji' and item_id = '水'",
    )
    expect(triggers).toHaveLength(1)
    expectFsrs(triggers[0], snapshotKanjiWrong)
    const words = await db.query<Record<string, unknown>>(
      "select * from public.user_progress where item_type = 'vocab' and item_id = '水曜日'",
    )
    expect(words).toHaveLength(1)
    expectFsrs(words[0], snapshotWordFirst)
  })

  it('accumulates progress across a second session, counting the element once per session', async () => {
    await db.asUser(U1, async () => {
      // Finish the first session the way the game does.
      await db.query(
        `update public.game_sessions
           set status = 'completada', elapsed_seconds = 20, remaining_seconds = 40,
               total_answers = 4, correct_answers = 2, wrong_answers = 2, unique_items = 2,
               ended_at = started_at + interval '20 seconds'
         where id = $1`,
        [sessionOne],
      )

      // Re-open progress like a new game would: FSRS continues from the stored card.
      const storedMizu = await db.query<Record<string, unknown>>(
        "select * from public.user_progress where item_type = 'kanji' and item_id = '水'",
      )
      const storedWednesday = await db.query<Record<string, unknown>>(
        "select * from public.user_progress where item_type = 'vocab' and item_id = '水曜日'",
      )
      const mizuPrevious: FsrsSnapshot = {
        due: iso(storedMizu[0].due),
        stability: Number(storedMizu[0].stability),
        difficulty: Number(storedMizu[0].difficulty),
        elapsed_days: Number(storedMizu[0].elapsed_days),
        scheduled_days: Number(storedMizu[0].scheduled_days),
        learning_steps: Number(storedMizu[0].learning_steps),
        reps: Number(storedMizu[0].reps),
        lapses: Number(storedMizu[0].lapses),
        state: Number(storedMizu[0].state) as FsrsSnapshot['state'],
        last_review: iso(storedMizu[0].last_review),
      }
      const wednesdayPrevious: FsrsSnapshot = {
        due: iso(storedWednesday[0].due),
        stability: Number(storedWednesday[0].stability),
        difficulty: Number(storedWednesday[0].difficulty),
        elapsed_days: Number(storedWednesday[0].elapsed_days),
        scheduled_days: Number(storedWednesday[0].scheduled_days),
        learning_steps: Number(storedWednesday[0].learning_steps),
        reps: Number(storedWednesday[0].reps),
        lapses: Number(storedWednesday[0].lapses),
        state: Number(storedWednesday[0].state) as FsrsSnapshot['state'],
        last_review: iso(storedWednesday[0].last_review),
      }
      snapshotKanjiNext = reviewFsrs(mizuPrevious, true, new Date(T0.getTime() + DAY))
      snapshotWordNext = reviewFsrs(wednesdayPrevious, true, new Date(T0.getTime() + DAY + MINUTE))

      sessionTwo = await newSession(db, 'repaso', 'mixto')
      const first = await callAttempt(db, {
        sessionId: sessionTwo,
        itemType: 'kanji',
        itemId: '水',
        prompt: '水',
        expected: 'mizu',
        submitted: 'mizu',
        correct: true,
        responseMs: 700,
        fsrs: snapshotKanjiNext,
      })
      expect(first.counted).toBe(true)
      const second = await callAttempt(db, {
        sessionId: sessionTwo,
        itemType: 'vocab',
        itemId: '水曜日',
        prompt: '水曜日',
        expected: 'suiyōbi',
        submitted: 'suiyoubi',
        correct: true,
        responseMs: 1100,
        fsrs: snapshotWordNext,
      })
      expect(second.counted).toBe(true)

      // Session one is still completed with its own totals.
      const firstSession = await db.query<Record<string, unknown>>(
        'select status, total_answers, correct_answers, wrong_answers, unique_items from public.game_sessions where id = $1',
        [sessionOne],
      )
      expect(firstSession[0]).toEqual({
        status: 'completada',
        total_answers: 4,
        correct_answers: 2,
        wrong_answers: 2,
        unique_items: 2,
      })

      // 水: new FSRS schedule + accumulated counts (1 correct + 1 wrong from session one).
      const mizu = await progressRow(db, 'kanji', '水')
      expectFsrs(mizu, snapshotKanjiNext)
      expect(mizu.reps).toBe(2)
      // A Good after Again stays in Learning (next step is 10 min), so the
      // stored card follows FSRS rather than jumping to a 2-day interval.
      expect(mizu.state).toBe(1)
      expect(mizu.state).toBe(snapshotKanjiNext.state)
      expect(mizu.scheduled_days).toBe(snapshotKanjiNext.scheduled_days)
      expect(mizu.correct_count).toBe(1)
      expect(mizu.wrong_count).toBe(1)
      expect(mizu.last_response_ms).toBe(700)

      // 水曜日: second correct review; the ignored wrong answer from session one is not counted.
      const wednesday = await progressRow(db, 'vocab', '水曜日')
      expectFsrs(wednesday, snapshotWordNext)
      expect(wednesday.reps).toBe(2)
      expect(wednesday.state).toBe(snapshotWordNext.state)
      expect(wednesday.state).toBe(2)
      expect(wednesday.scheduled_days).toBe(snapshotWordNext.scheduled_days)
      expect(wednesday.scheduled_days).toBeGreaterThanOrEqual(2)
      expect(wednesday.correct_count).toBe(2)
      expect(wednesday.wrong_count).toBe(0)
      expect(wednesday.last_response_ms).toBe(1100)

      // One FSRS-counted attempt per element per session → 4 counted logs across both sessions.
      const counted = await db.query<{ session_id: string; item_type: string; item_id: string }>(
        'select session_id, item_type, item_id from public.review_logs where counted_for_fsrs order by id',
      )
      expect(counted).toEqual([
        { session_id: sessionOne, item_type: 'kanji', item_id: '水' },
        { session_id: sessionOne, item_type: 'vocab', item_id: '水曜日' },
        { session_id: sessionTwo, item_type: 'kanji', item_id: '水' },
        { session_id: sessionTwo, item_type: 'vocab', item_id: '水曜日' },
      ])
      const totalLogs = await db.query<{ n: number }>('select count(*)::int as n from public.review_logs')
      expect(totalLogs[0].n).toBe(6)
    })
  })
})

describe('per-user isolation', () => {
  it('user 2 can neither read nor write user 1 data, and RPCs cannot cross sessions', async () => {
    await db.asUser(U2, async () => {
      expect(await db.query('select * from public.user_progress')).toEqual([])
      expect(await db.query('select * from public.review_logs')).toEqual([])
      expect(await db.query('select * from public.game_sessions')).toEqual([])
      expect(await db.query('select * from public.game_sessions where id = $1', [sessionOne])).toEqual([])
      expect(await db.query('select * from public.review_logs where session_id = $1', [sessionOne])).toEqual([])

      // Cannot call the RPC against someone else's session.
      const forged: AttemptSpec = {
        sessionId: sessionOne,
        itemType: 'kanji',
        itemId: '水',
        prompt: '水',
        expected: 'mizu',
        submitted: 'mizu',
        correct: true,
        fsrs: reviewFsrs(null, true, T0),
      }
      await expect(callAttempt(db, forged)).rejects.toThrow(/game session not found/)

      // Cannot insert rows on behalf of another user (WITH CHECK on auth.uid()).
      await expect(
        db.query("insert into public.game_sessions (mode, item_type, user_id) values ('repaso', 'mixto', $1)", [U1]),
      ).rejects.toThrow(/row-level security/i)
      await expect(
        db.query("insert into public.user_progress (user_id, item_type, item_id) values ($1, 'kanji', '水')", [U1]),
      ).rejects.toThrow(/row-level security/i)
      await expect(
        db.query(
          "insert into public.review_logs (user_id, session_id, item_type, item_id, prompt, expected, submitted, correct, counted_for_fsrs, rating, response_ms) values ($1, $2, 'kanji', '水', '水', 'mizu', 'mizu', true, true, 3, 100)",
          [U1, sessionOne],
        ),
      ).rejects.toThrow(/row-level security/i)

      // User 2 can only record attempts in their own session.
      sessionU2 = await newSession(db, 'repaso', 'mixto')
      const own = await callAttempt(db, {
        sessionId: sessionU2,
        itemType: 'kanji',
        itemId: '水',
        prompt: '水',
        expected: 'mizu',
        submitted: 'sui',
        correct: false,
        responseMs: 400,
        fsrs: reviewFsrs(null, false, T0),
      })
      expect(own.counted).toBe(true)

      // Updates only touch user 2's own row.
      const updated = await db.query<{ user_id: string; correct_count: number }>(
        'update public.user_progress set correct_count = 999 returning user_id, correct_count',
      )
      expect(updated).toEqual([{ user_id: U2, correct_count: 999 }])
    })

    // User 1's progress and logs are exactly as before.
    const u1Progress = await db.query<{ item_id: string; correct_count: number; wrong_count: number; reps: number }>(
      'select item_id, correct_count, wrong_count, reps from public.user_progress where user_id = $1 order by item_id',
      [U1],
    )
    expect(u1Progress).toEqual([
      { item_id: '水', correct_count: 1, wrong_count: 1, reps: 2 },
      { item_id: '水曜日', correct_count: 2, wrong_count: 0, reps: 2 },
    ])
    const u1Logs = await db.query<{ n: number }>(
      'select count(*)::int as n from public.review_logs where user_id = $1',
      [U1],
    )
    expect(u1Logs[0].n).toBe(6)
    const u1Sessions = await db.query<{ n: number }>(
      'select count(*)::int as n from public.game_sessions where user_id = $1',
      [U1],
    )
    expect(u1Sessions[0].n).toBe(2)

    // Superuser view confirms two isolated tenants.
    const totals = await db.query<{ user_id: string; n: number }>(
      'select user_id, count(*)::int as n from public.user_progress group by user_id order by user_id',
    )
    expect(totals).toEqual([
      { user_id: U1, n: 2 },
      { user_id: U2, n: 1 },
    ])
  })
})

describe('database-level guards', () => {
  it('rejects malformed record_attempt calls without changing progress or logs', async () => {
    const snapshot = reviewFsrs(null, true, T0)
    await db.asUser(U2, async () => {
      await expect(
        callAttempt(db, {
          sessionId: sessionU2,
          itemType: 'mixto',
          itemId: '水',
          correct: true,
          fsrs: snapshot,
        }),
      ).rejects.toThrow(/invalid item type/)
      await expect(
        callAttempt(db, {
          sessionId: sessionU2,
          itemType: 'kanji',
          itemId: '水',
          correct: true,
          responseMs: -1,
          fsrs: snapshot,
        }),
      ).rejects.toThrow(/invalid response time/)
      await expect(
        callAttempt(db, {
          sessionId: '00000000-0000-4000-8000-000000000000',
          itemType: 'kanji',
          itemId: '水',
          correct: true,
          fsrs: snapshot,
        }),
      ).rejects.toThrow(/game session not found/)
    })
    const logs = await db.query<{ n: number }>('select count(*)::int as n from public.review_logs where user_id = $1', [U2])
    expect(logs[0].n).toBe(1)
    const logsAll = await db.query<{ n: number }>('select count(*)::int as n from public.review_logs')
    expect(logsAll[0].n).toBe(7)
  })

  it('the review_logs constraints enforce one FSRS-counted attempt per element and session', async () => {
    await expect(
      db.query(
        `insert into public.review_logs
           (user_id, session_id, item_type, item_id, prompt, expected, submitted, correct, counted_for_fsrs, rating, response_ms)
         values ($1, $2, 'kanji', '水', '水', 'mizu', 'mizu', true, true, 3, 100)`,
        [U2, sessionU2],
      ),
    ).rejects.toThrow(/review_logs_counted_once_idx|duplicate key/i)
    await expect(
      db.query(
        `insert into public.review_logs
           (user_id, session_id, item_type, item_id, prompt, expected, submitted, correct, counted_for_fsrs, rating, response_ms)
         values ($1, $2, 'kanji', '日', '日', 'nichi', 'nichi', true, true, null, 100)`,
        [U2, sessionU2],
      ),
    ).rejects.toThrow(/check constraint/i)
  })
})

describe('final-fantasy-vi import SQL applies as a catalog tag', () => {
  it('applies the generated migration and permits a shared sort_order across tags', async () => {
    const kanji = await db.query<{ id: string }>('select id from public.kanji')
    const joyo = new Set(kanji.map((row) => row.id))
    expect(joyo.size).toBe(2136)

    // Synthetic rows only: 水 keeps tourism sort_order 1 and would also get
    // final-fantasy-vi sort_order 1, which the old UNIQUE (kanji_id, sort_order)
    // would have rejected.
    const syntheticProvenance = 'SYNTHETIC TEST FIXTURE — not a real Final Fantasy VI source'
    const entries = parseFfviJson(
      JSON.stringify([
        { kanji: '水', order: 1, provenance: syntheticProvenance },
        { kanji: '火', order: 2, provenance: syntheticProvenance },
      ]),
      { joyo },
    )
    const sql = buildFfviSql(entries)
    const before = await db.query<Record<string, unknown>>(
      "select tag, provenance, sort_order from public.kanji_tags where kanji_id = '水' order by tag",
    )
    expect(before.map((row) => row.tag)).toEqual(['tourism'])

    try {
      await db.exec(sql)
      // Re-applying the same plain inserts fails loudly (no silent overwrite).
      await expect(db.exec(sql)).rejects.toThrow(/duplicate key/i)

      const waterTags = await db.query<{ tag: string; provenance: string; sort_order: number }>(
        "select tag, provenance, sort_order from public.kanji_tags where kanji_id = '水' order by tag",
      )
      expect(waterTags).toEqual([
        { tag: 'final-fantasy-vi', provenance: syntheticProvenance, sort_order: 1 },
        { tag: 'tourism', provenance: before[0].provenance, sort_order: before[0].sort_order },
      ])

      // The new rows are ordinary catalog data: readable by signed-out visitors.
      await db.asAnon(async () => {
        const rows = await db.query<{ kanji_id: string; sort_order: number }>(
          "select kanji_id, sort_order from public.kanji_tags where tag = 'final-fantasy-vi' order by sort_order",
        )
        expect(rows).toEqual([
          { kanji_id: '水', sort_order: 1 },
          { kanji_id: '火', sort_order: 2 },
        ])
      })
    } finally {
      await db.exec("delete from public.kanji_tags where tag = 'final-fantasy-vi'")
    }

    const after = await db.query<{ n: number }>(
      "select count(*)::int as n from public.kanji_tags where tag = 'final-fantasy-vi'",
    )
    expect(after[0].n).toBe(0)
  })
})
