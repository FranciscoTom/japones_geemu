/**
 * FSRS (ts-fsrs v6) scheduling for a single element.
 *
 * One review per element and session is applied: the first answer maps to
 * Again (wrong) or Good (correct). Later answers in the same session are only
 * logged. The persisted snapshot is the complete scheduler card, so statuses
 * are derived from the real FSRS intervals, not from answer counts.
 */
import { createEmptyCard, fsrs, generatorParameters, Rating, type Card, type State } from 'ts-fsrs'
import type { FsrsSnapshot, FsrsState, ProgressRow } from './types'

// Fuzz would make intervals non-deterministic for tests and hard to explain;
// the FSRS-6 default weights are used as-is.
const scheduler = fsrs(generatorParameters({ enable_fuzz: false }))
const DAY_MS = 86_400_000

export function toFsrsSnapshot(row: ProgressRow | null | undefined): FsrsSnapshot | null {
  if (!row || !row.due) return null
  return {
    due: row.due,
    stability: row.stability,
    difficulty: row.difficulty,
    elapsed_days: row.elapsed_days,
    scheduled_days: row.scheduled_days,
    learning_steps: row.learning_steps,
    reps: row.reps,
    lapses: row.lapses,
    state: row.state,
    last_review: row.last_review,
  }
}

export function toFsrsCard(snapshot: FsrsSnapshot): Card {
  return {
    due: new Date(snapshot.due),
    stability: snapshot.stability,
    difficulty: snapshot.difficulty,
    scheduled_days: snapshot.scheduled_days,
    learning_steps: snapshot.learning_steps,
    reps: snapshot.reps,
    lapses: snapshot.lapses,
    state: snapshot.state as State,
    last_review: snapshot.last_review ? new Date(snapshot.last_review) : undefined,
  }
}

/**
 * Apply one answer to an element's FSRS card.
 * `previous === null` means the element has no stored progress yet.
 */
export function reviewFsrs(previous: FsrsSnapshot | null, correct: boolean, now: Date): FsrsSnapshot {
  const card = previous ? toFsrsCard(previous) : createEmptyCard(now)
  const grade = correct ? Rating.Good : Rating.Again
  const { card: next } = scheduler.next(card, now, grade)
  const elapsedDays = previous?.last_review
    ? Math.max(0, (now.getTime() - Date.parse(previous.last_review)) / DAY_MS)
    : 0
  return {
    due: next.due.toISOString(),
    stability: next.stability,
    difficulty: next.difficulty,
    elapsed_days: elapsedDays,
    scheduled_days: next.scheduled_days,
    learning_steps: next.learning_steps,
    reps: next.reps,
    lapses: next.lapses,
    state: next.state as FsrsState,
    last_review: next.last_review ? next.last_review.toISOString() : null,
  }
}
