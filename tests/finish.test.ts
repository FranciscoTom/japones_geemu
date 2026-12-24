import { describe, expect, it } from 'vitest'
import {
  addSessionAnswer,
  buildFinishOutcome,
  canAcceptAnswer,
  claimFinish,
  createSessionStats,
} from '../lib/game'

describe('manual finish', () => {
  it('builds the saved results with the stats and timer left at the click moment', () => {
    const stats = createSessionStats()
    addSessionAnswer(stats, 'kanji:水', true)
    addSessionAnswer(stats, 'kanji:日', false)
    addSessionAnswer(stats, 'kanji:水', true)

    const startedAt = '2026-12-24T12:00:00.000Z'
    const deadlineMs = Date.parse('2026-12-24T12:01:05.000Z') // includes a +5 s bonus
    const endedAtMs = Date.parse('2026-12-24T12:00:20.000Z') // manual stop with 45 s left

    const { finish, summary } = buildFinishOutcome({
      sessionId: 'session-1',
      mode: 'nuevos',
      itemType: 'kanji',
      plannedSeconds: 60,
      startedAt,
      deadlineMs,
      endedAtMs,
      stats,
    })

    expect(finish).toEqual({
      status: 'completada',
      elapsed_seconds: 20,
      remaining_seconds: 45,
      total_answers: 3,
      correct_answers: 2,
      wrong_answers: 1,
      unique_items: 2,
      ended_at: '2026-12-24T12:00:20.000Z',
    })
    expect(summary).toEqual({
      sessionId: 'session-1',
      mode: 'nuevos',
      itemType: 'kanji',
      plannedSeconds: 60,
      elapsedSeconds: 20,
      remainingSeconds: 45,
      totalAnswers: 3,
      correctAnswers: 2,
      wrongAnswers: 1,
      uniqueItems: 2,
      startedAt,
      endedAt: '2026-12-24T12:00:20.000Z',
    })
  })

  it('stops the game once and blocks later timer ticks and answer records', () => {
    const ended = { current: false }
    let timerTicks = 0
    let recordedAttempts = 0

    const tick = () => {
      if (ended.current) return
      timerTicks += 1
    }
    const submit = (phase: string, busy: boolean) => {
      if (!canAcceptAnswer(phase, busy, ended.current)) return
      recordedAttempts += 1
    }

    expect(canAcceptAnswer('playing', false, ended.current)).toBe(true)

    // Manual "Terminar juego": claim finalization once and enter finishing phase.
    expect(claimFinish(ended)).toBe(true)
    const phase = 'finishing'
    const frozenTimer = timerTicks

    // React may not have re-rendered yet: the ended flag already blocks submits/ticks.
    submit('playing', false)
    tick()
    expect(timerTicks).toBe(frozenTimer)
    expect(recordedAttempts).toBe(0)

    // Once finishing, neither timer nor answers run, and another finish is ignored.
    submit(phase, false)
    tick()
    expect(claimFinish(ended)).toBe(false)
    expect(timerTicks).toBe(frozenTimer)
    expect(recordedAttempts).toBe(0)

    // A new run starts with a fresh guard.
    ended.current = false
    tick()
    submit('playing', false)
    expect(timerTicks).toBe(frozenTimer + 1)
    expect(recordedAttempts).toBe(1)
  })
})
