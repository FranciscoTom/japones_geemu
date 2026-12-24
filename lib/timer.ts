/**
 * Timer rules of the game: start at 60 s, +5 s per correct answer,
 * −3 s per wrong answer, clamped at 0, and the game ends when 0 is reached.
 *
 * The live game uses an absolute deadline so that throttled or delayed ticks
 * never drift; the plain-seconds helper expresses the same rules for tests
 * and documentation.
 */

export const INITIAL_SECONDS = 60
export const CORRECT_BONUS_SECONDS = 5
export const WRONG_PENALTY_SECONDS = 3
export const CORRECT_BONUS_MS = CORRECT_BONUS_SECONDS * 1000
export const WRONG_PENALTY_MS = WRONG_PENALTY_SECONDS * 1000

/** Remaining whole seconds, rounded up so the display only shows 0 when time is up. */
export function remainingSecondsAt(deadlineMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000))
}

/**
 * Deadline after answering. An already expired timer stays expired, and the
 * wrong-answer penalty never pushes the deadline below "now" (clamp at 0).
 */
export function applyAnswerToDeadline(deadlineMs: number, nowMs: number, correct: boolean): number {
  if (nowMs >= deadlineMs) return deadlineMs
  const next = deadlineMs + (correct ? CORRECT_BONUS_MS : -WRONG_PENALTY_MS)
  return Math.max(nowMs, next)
}

/** Same rules expressed directly in seconds (0 means the game has ended). */
export function applyAnswerSeconds(currentSeconds: number, correct: boolean): number {
  const base = Math.max(0, currentSeconds)
  if (base === 0) return 0
  return Math.max(0, base + (correct ? CORRECT_BONUS_SECONDS : -WRONG_PENALTY_SECONDS))
}

export function isTimeUp(deadlineMs: number, nowMs: number): boolean {
  return nowMs >= deadlineMs
}
