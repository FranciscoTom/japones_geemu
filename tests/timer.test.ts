import { describe, expect, it } from 'vitest'
import {
  CORRECT_BONUS_MS,
  CORRECT_BONUS_SECONDS,
  INITIAL_SECONDS,
  WRONG_PENALTY_MS,
  WRONG_PENALTY_SECONDS,
  applyAnswerSeconds,
  applyAnswerToDeadline,
  isTimeUp,
  remainingSecondsAt,
} from '../lib/timer'

describe('timer constants', () => {
  it('starts at 60 s, +5 s for a correct answer and -3 s for a wrong one', () => {
    expect(INITIAL_SECONDS).toBe(60)
    expect(CORRECT_BONUS_SECONDS).toBe(5)
    expect(WRONG_PENALTY_SECONDS).toBe(3)
    expect(CORRECT_BONUS_MS).toBe(5000)
    expect(WRONG_PENALTY_MS).toBe(3000)
  })
})

describe('applyAnswerSeconds (plain seconds)', () => {
  it('adds 5 seconds for a correct answer', () => {
    expect(applyAnswerSeconds(60, true)).toBe(65)
    expect(applyAnswerSeconds(1, true)).toBe(6)
  })

  it('subtracts 3 seconds for a wrong answer', () => {
    expect(applyAnswerSeconds(60, false)).toBe(57)
    expect(applyAnswerSeconds(5, false)).toBe(2)
  })

  it('clamps at zero and never revives a finished game', () => {
    expect(applyAnswerSeconds(2, false)).toBe(0)
    expect(applyAnswerSeconds(1, false)).toBe(0)
    expect(applyAnswerSeconds(0, false)).toBe(0)
    expect(applyAnswerSeconds(0, true)).toBe(0)
    expect(applyAnswerSeconds(-10, false)).toBe(0)
    expect(applyAnswerSeconds(-10, true)).toBe(0)
  })
})

describe('deadline helpers (live game)', () => {
  const T = 1_000_000
  const deadline = T + 60_000

  it('adds 5 s to the deadline on a correct answer', () => {
    const next = applyAnswerToDeadline(deadline, T + 10_000, true)
    expect(next).toBe(deadline + 5_000)
    // 10 s have passed since T, so 55 s are left on the new 65 s deadline.
    expect(remainingSecondsAt(next, T + 10_000)).toBe(55)
  })

  it('subtracts 3 s from the deadline on a wrong answer', () => {
    const next = applyAnswerToDeadline(deadline, T + 10_000, false)
    expect(next).toBe(deadline - 3_000)
    expect(remainingSecondsAt(next, T + 10_000)).toBe(47)
  })

  it('clamps the deadline at "now" when the penalty is larger than the time left', () => {
    expect(applyAnswerToDeadline(deadline, deadline - 1_000, false)).toBe(deadline - 1_000)
    expect(applyAnswerToDeadline(deadline, deadline - 2_500, false)).toBe(deadline - 2_500)
    expect(remainingSecondsAt(applyAnswerToDeadline(deadline, deadline - 1_000, false), deadline - 1_000)).toBe(0)
  })

  it('never extends a deadline that has already expired', () => {
    expect(applyAnswerToDeadline(deadline, deadline, true)).toBe(deadline)
    expect(applyAnswerToDeadline(deadline, deadline + 5_000, true)).toBe(deadline)
    expect(applyAnswerToDeadline(deadline, deadline + 5_000, false)).toBe(deadline)
    expect(isTimeUp(deadline, deadline)).toBe(true)
    expect(isTimeUp(deadline, deadline + 1)).toBe(true)
    expect(isTimeUp(deadline, deadline - 1)).toBe(false)
  })

  it('rounds remaining seconds up and floors at zero for display', () => {
    expect(remainingSecondsAt(deadline, T)).toBe(60)
    expect(remainingSecondsAt(deadline, T + 1)).toBe(60)
    expect(remainingSecondsAt(deadline, T + 999)).toBe(60)
    expect(remainingSecondsAt(deadline, T + 1_000)).toBe(59)
    expect(remainingSecondsAt(deadline, T + 1_001)).toBe(59)
    expect(remainingSecondsAt(deadline, deadline - 1)).toBe(1)
    expect(remainingSecondsAt(deadline, deadline)).toBe(0)
    expect(remainingSecondsAt(deadline, deadline + 10_000)).toBe(0)
  })

  it('matches a whole game: three answers taking 2 s each leave 61 s', () => {
    let current = deadline
    let now = T
    for (const correct of [true, false, true]) {
      now += 2_000
      current = applyAnswerToDeadline(current, now, correct)
    }
    expect(remainingSecondsAt(current, now)).toBe(61)
    expect(applyAnswerSeconds(applyAnswerSeconds(applyAnswerSeconds(60, true), false), true)).toBe(67)
  })
})
