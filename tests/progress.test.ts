import { describe, expect, it } from 'vitest'
import { CATALOG_UNIVERSE } from '../lib/catalog'
import {
  PROGRESS_STATUS_LABELS,
  STABLE_INTERVAL_DAYS,
  isDue,
  isSeen,
  progressKey,
  progressStatus,
  summarizeKana,
  summarizeProgress,
} from '../lib/progress'
import type { ItemType, ProgressRow } from '../lib/types'

const NOW = Date.parse('2026-12-24T12:00:00.000Z')
const PAST = '2026-12-24T11:00:00.000Z'
const FUTURE = '2026-12-25T12:00:00.000Z'

function row(item_type: ItemType, item_id: string, patch: Partial<ProgressRow> = {}): ProgressRow {
  return {
    user_id: 'u1',
    item_type,
    item_id,
    due: FUTURE,
    stability: 3,
    difficulty: 5,
    elapsed_days: 0,
    scheduled_days: 2,
    learning_steps: 0,
    reps: 2,
    lapses: 0,
    state: 2,
    last_review: PAST,
    correct_count: 2,
    wrong_count: 0,
    last_response_ms: 1200,
    created_at: PAST,
    updated_at: PAST,
    ...patch,
  }
}

describe('progressStatus', () => {
  it('no row / New state is pending', () => {
    expect(progressStatus(null)).toBe('pendiente')
    expect(progressStatus(undefined)).toBe('pendiente')
    expect(progressStatus({ state: 0, scheduled_days: 0 })).toBe('pendiente')
    expect(PROGRESS_STATUS_LABELS.pendiente).toBe('Pendiente')
  })

  it('Learning and Relearning states are "aprendizaje"', () => {
    expect(progressStatus({ state: 1, scheduled_days: 0 })).toBe('aprendizaje')
    expect(progressStatus({ state: 3, scheduled_days: 0 })).toBe('aprendizaje')
  })

  it('Review state is "estable" only at a scheduled interval of 21 days or more', () => {
    expect(STABLE_INTERVAL_DAYS).toBe(21)
    expect(progressStatus({ state: 2, scheduled_days: 2 })).toBe('revision')
    expect(progressStatus({ state: 2, scheduled_days: 20.99 })).toBe('revision')
    expect(progressStatus({ state: 2, scheduled_days: 21 })).toBe('estable')
    expect(progressStatus({ state: 2, scheduled_days: 46 })).toBe('estable')
    expect(PROGRESS_STATUS_LABELS.estable).toBe('Estable')
    expect(PROGRESS_STATUS_LABELS.revision).toBe('En revisión')
    expect(PROGRESS_STATUS_LABELS.aprendizaje).toBe('En aprendizaje')
  })

  it('status depends on the FSRS interval, not on the number of correct answers', () => {
    const manyCorrectShortInterval = row('kanji', '水', { correct_count: 50, scheduled_days: 20, state: 2 })
    const fewCorrectLongInterval = row('kanji', '日', { correct_count: 1, scheduled_days: 21, state: 2 })
    expect(progressStatus(manyCorrectShortInterval)).toBe('revision')
    expect(progressStatus(fewCorrectLongInterval)).toBe('estable')
  })
})

describe('isSeen and isDue', () => {
  it('only rows with a real FSRS state count as seen', () => {
    expect(isSeen(null)).toBe(false)
    expect(isSeen({ state: 0 })).toBe(false)
    expect(isSeen({ state: 1 })).toBe(true)
    expect(isSeen({ state: 2 })).toBe(true)
    expect(isSeen({ state: 3 })).toBe(true)
  })

  it('an element is due when it has been seen and its due date is now or earlier', () => {
    expect(isDue(row('kanji', '水', { due: PAST }), NOW)).toBe(true)
    expect(isDue(row('kanji', '水', { due: new Date(NOW).toISOString() }), NOW)).toBe(true)
    expect(isDue(row('kanji', '水', { due: FUTURE }), NOW)).toBe(false)
    expect(isDue(row('kanji', '水', { due: null }), NOW)).toBe(false)
    expect(isDue(row('kanji', '水', { state: 0, due: PAST }), NOW)).toBe(false)
    expect(isDue(null, NOW)).toBe(false)
  })

  it('builds stable keys per item type and item id', () => {
    expect(progressKey('kanji', '水')).toBe('kanji:水')
    expect(progressKey('vocab', '水')).toBe('vocab:水')
    expect(progressKey('kana', 'hiragana:あ')).toBe('kana:hiragana:あ')
  })
})

describe('summarizeProgress', () => {
  it('aggregates kanji and vocabulary independently against the 2,136 / 5,058 catalog', () => {
    const rows: ProgressRow[] = [
      // stable, due
      row('kanji', '水', { state: 2, scheduled_days: 30, due: PAST }),
      // in review, not yet due
      row('kanji', '日', { state: 2, scheduled_days: 20, due: FUTURE }),
      // learning
      row('kanji', '月', { state: 1, scheduled_days: 0, due: FUTURE }),
      // vocabulary in review, due (independent from kanji 水)
      row('vocab', '水曜日', { state: 2, scheduled_days: 2, due: PAST }),
      // New state: not counted as seen or due
      row('vocab', '水道', { state: 0, scheduled_days: 0, due: PAST }),
      // kana belongs to its own module
      row('kana', 'hiragana:あ', { state: 2, scheduled_days: 30, due: PAST }),
      // unknown ids never inflate the catalog totals
      row('kanji', '龍', { state: 2, scheduled_days: 30, due: PAST }),
      row('vocab', '存在しない語', { state: 2, scheduled_days: 30, due: PAST }),
    ]

    const summary = summarizeProgress(rows, CATALOG_UNIVERSE, NOW)
    expect(summary.kanji).toEqual({
      total: 2136,
      seen: 3,
      pending: 2133,
      due: 1,
      aprendizaje: 1,
      revision: 1,
      estable: 1,
    })
    expect(summary.vocab).toEqual({
      total: 5058,
      seen: 1,
      pending: 5057,
      due: 1,
      aprendizaje: 0,
      revision: 1,
      estable: 0,
    })
    expect(summary.seenTotal).toBe(4)
    expect(summary.dueTotal).toBe(2)
    expect(summary.stableTotal).toBe(1)
  })

  it('reports nothing pending and zero seen for a brand-new user', () => {
    const summary = summarizeProgress([], CATALOG_UNIVERSE, NOW)
    expect(summary.kanji).toEqual({
      total: 2136,
      seen: 0,
      pending: 2136,
      due: 0,
      aprendizaje: 0,
      revision: 0,
      estable: 0,
    })
    expect(summary.vocab.pending).toBe(5058)
    expect(summary.seenTotal).toBe(0)
    expect(summary.dueTotal).toBe(0)
  })

  it('kanji and vocabulary due counts are independent', () => {
    const onlyVocabDue = summarizeProgress(
      [
        row('kanji', '水', { due: FUTURE, state: 2, scheduled_days: 30 }),
        row('vocab', '水曜日', { due: PAST, state: 2, scheduled_days: 2 }),
      ],
      CATALOG_UNIVERSE,
      NOW,
    )
    expect(onlyVocabDue.kanji.due).toBe(0)
    expect(onlyVocabDue.vocab.due).toBe(1)
    expect(onlyVocabDue.dueTotal).toBe(1)
  })
})

describe('summarizeKana', () => {
  it('counts only rows of the requested script and ignores main-module rows', () => {
    const rows: ProgressRow[] = [
      row('kana', 'hiragana:あ', { state: 2, scheduled_days: 30, due: PAST }),
      row('kana', 'hiragana:い', { state: 1, scheduled_days: 0, due: FUTURE }),
      row('kana', 'katakana:ア', { state: 2, scheduled_days: 5, due: FUTURE }),
      row('kanji', '水', { state: 2, scheduled_days: 30, due: PAST }),
    ]
    expect(summarizeKana(rows, 'hiragana', 104, NOW)).toEqual({
      total: 104,
      seen: 2,
      due: 1,
      aprendizaje: 1,
      revision: 0,
      estable: 1,
    })
    expect(summarizeKana(rows, 'katakana', 104, NOW)).toEqual({
      total: 104,
      seen: 1,
      due: 0,
      aprendizaje: 0,
      revision: 1,
      estable: 0,
    })
    expect(summarizeKana([], 'katakana', 104, NOW).seen).toBe(0)
  })
})
