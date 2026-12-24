import { describe, expect, it } from 'vitest'
import {
  reviewFsrs,
  toFsrsCard,
  toFsrsSnapshot,
} from '../lib/fsrs'
import { progressStatus } from '../lib/progress'
import type { FsrsSnapshot, ProgressRow } from '../lib/types'

const T0 = new Date('2026-12-24T12:00:00.000Z')
const MINUTE = 60_000

function reviewAtDue(snapshot: FsrsSnapshot, index = 0): FsrsSnapshot {
  const base = Date.parse(snapshot.due)
  // offset lets tests add a small delay without changing the day count.
  return reviewFsrs(snapshot, true, new Date(base + index * MINUTE))
}

describe('reviewFsrs: first answer of an element', () => {
  it('a correct first answer maps to Good and enters Learning (+10 min)', () => {
    const next = reviewFsrs(null, true, T0)
    expect(next.state).toBe(1)
    expect(next.reps).toBe(1)
    expect(next.lapses).toBe(0)
    expect(next.learning_steps).toBe(1)
    expect(next.scheduled_days).toBe(0)
    expect(next.elapsed_days).toBe(0)
    expect(next.due).toBe('2026-12-24T12:10:00.000Z')
    expect(next.last_review).toBe(T0.toISOString())
    expect(next.stability).toBeGreaterThan(0)
    expect(next.stability).toBeLessThan(5)
    expect(next.difficulty).toBeGreaterThan(1)
    expect(next.difficulty).toBeLessThan(10)
    expect(progressStatus(next)).toBe('aprendizaje')
  })

  it('a wrong first answer maps to Again and enters Learning (+1 min) with higher difficulty', () => {
    const good = reviewFsrs(null, true, T0)
    const wrong = reviewFsrs(null, false, T0)
    expect(wrong.state).toBe(1)
    expect(wrong.reps).toBe(1)
    expect(wrong.lapses).toBe(0)
    expect(wrong.learning_steps).toBe(0)
    expect(wrong.scheduled_days).toBe(0)
    expect(wrong.due).toBe('2026-12-24T12:01:00.000Z')
    expect(wrong.stability).toBeGreaterThan(0)
    expect(wrong.stability).toBeLessThan(good.stability)
    expect(wrong.difficulty).toBeGreaterThan(good.difficulty)
    expect(progressStatus(wrong)).toBe('aprendizaje')
  })

  it('does not mutate its input and returns a complete serializable snapshot', () => {
    const first = reviewFsrs(null, true, T0)
    const frozen = JSON.stringify(first)
    reviewFsrs(first, false, new Date(T0.getTime() + 10 * MINUTE))
    expect(JSON.stringify(first)).toBe(frozen)
    expect(first.elapsed_days).toBe(0)
    expect(typeof first.due).toBe('string')
    expect(typeof first.stability).toBe('number')
  })
})

describe('reviewFsrs: repeated correct answers follow FSRS intervals', () => {
  it('progresses Learning → Review with growing 2, 11 and 46 day intervals', () => {
    const first = reviewFsrs(null, true, T0)
    const second = reviewAtDue(first)
    const third = reviewAtDue(second)
    const fourth = reviewAtDue(third)

    expect(second.state).toBe(2)
    expect(second.scheduled_days).toBe(2)
    expect(third.state).toBe(2)
    expect(third.scheduled_days).toBe(11)
    expect(fourth.state).toBe(2)
    expect(fourth.scheduled_days).toBe(46)

    expect(second.scheduled_days).toBeGreaterThan(first.scheduled_days)
    expect(third.scheduled_days).toBeGreaterThan(second.scheduled_days)
    expect(fourth.scheduled_days).toBeGreaterThan(third.scheduled_days)
    expect(fourth.stability).toBeGreaterThan(third.stability)
    expect(second.reps).toBe(2)
    expect(fourth.reps).toBe(4)
    expect(second.lapses).toBe(0)
  })

  it('records elapsed_days since the previous review when scheduling', () => {
    const first = reviewFsrs(null, true, T0)
    const second = reviewAtDue(first) // 10 minutes after the first review
    expect(second.elapsed_days).toBeCloseTo(10 / 1440, 8)
    const third = reviewAtDue(second) // 2 days later
    expect(third.elapsed_days).toBeCloseTo(2, 8)
    const fourth = reviewAtDue(third) // 11 days later
    expect(fourth.elapsed_days).toBeCloseTo(11, 8)
  })

  it('"stable" (scheduled interval ≥ 21 days) derives from FSRS, not from answer counts', () => {
    const first = reviewFsrs(null, true, T0)
    const second = reviewAtDue(first)
    const third = reviewAtDue(second)
    const fourth = reviewAtDue(third)

    // Three correct answers are not enough: FSRS only schedules 11 days.
    expect(third.reps).toBe(3)
    expect(third.scheduled_days).toBe(11)
    expect(progressStatus(third)).toBe('revision')

    // Four correct answers: FSRS schedules 46 days (≥ 21) → stable.
    expect(fourth.scheduled_days).toBe(46)
    expect(progressStatus(fourth)).toBe('estable')
  })

  it('a lapse maps to Again (Relearning), resets the scheduled interval and increments lapses', () => {
    let snapshot = reviewFsrs(null, true, T0)
    for (let i = 0; i < 3; i++) snapshot = reviewAtDue(snapshot)
    expect(snapshot.scheduled_days).toBe(46)
    expect(snapshot.state).toBe(2)

    const lapseAt = new Date(Date.parse(snapshot.due))
    const lapsed = reviewFsrs(snapshot, false, lapseAt)
    expect(lapsed.state).toBe(3)
    expect(lapsed.lapses).toBe(1)
    expect(lapsed.reps).toBe(snapshot.reps + 1)
    expect(lapsed.scheduled_days).toBe(0)
    expect(lapsed.due).toBe(new Date(lapseAt.getTime() + 10 * MINUTE).toISOString())
    expect(lapsed.difficulty).toBeGreaterThan(snapshot.difficulty)
    expect(progressStatus(lapsed)).toBe('aprendizaje')

    // Relearning: a correct answer brings it back to Review.
    const relearned = reviewFsrs(lapsed, true, new Date(lapsed.due))
    expect(relearned.state).toBe(2)
    expect(relearned.lapses).toBe(1)
    expect(relearned.scheduled_days).toBeGreaterThanOrEqual(1)
  })
})

describe('snapshot conversion', () => {
  it('toFsrsSnapshot returns null when there is no stored FSRS due date', () => {
    expect(toFsrsSnapshot(null)).toBeNull()
    expect(toFsrsSnapshot(undefined)).toBeNull()
    const row = { due: null } as unknown as ProgressRow
    expect(toFsrsSnapshot(row)).toBeNull()
  })

  it('round-trips a stored row into the scheduler card', () => {
    const snapshot = reviewFsrs(null, true, T0)
    const row: ProgressRow = {
      user_id: 'u1',
      item_type: 'kanji',
      item_id: '水',
      due: snapshot.due,
      stability: snapshot.stability,
      difficulty: snapshot.difficulty,
      elapsed_days: snapshot.elapsed_days,
      scheduled_days: snapshot.scheduled_days,
      learning_steps: snapshot.learning_steps,
      reps: snapshot.reps,
      lapses: snapshot.lapses,
      state: snapshot.state,
      last_review: snapshot.last_review,
      correct_count: 1,
      wrong_count: 0,
      last_response_ms: 1200,
      created_at: T0.toISOString(),
      updated_at: T0.toISOString(),
    }
    expect(toFsrsSnapshot(row)).toEqual(snapshot)
    const card = toFsrsCard(snapshot)
    expect(card.due.toISOString()).toBe(snapshot.due)
    expect(card.last_review?.toISOString()).toBe(snapshot.last_review ?? undefined)
    expect(card.state).toBe(snapshot.state)
    // A snapshot rebuilt from the row schedules exactly like the original.
    expect(reviewFsrs(toFsrsSnapshot(row), true, new Date(snapshot.due))).toEqual(
      reviewFsrs(snapshot, true, new Date(snapshot.due)),
    )
  })
})
