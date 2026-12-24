import { describe, expect, it } from 'vitest'
import {
  ALL_KANJI,
  ALL_VOCABULARY,
  getKanji,
  getVocabulary,
  kanaForScript,
} from '../lib/catalog'
import {
  buildFreePool,
  buildKanaPool,
  buildNewPool,
  buildReviewPool,
  kanjiItem,
  kanaItem,
  pickNextItem,
  vocabItem,
} from '../lib/game'
import {
  DEFAULT_STUDY_COUNT,
  STUDY_COUNTS,
  pickNewKanji,
} from '../lib/study'
import type { GameItem } from '../lib/game'
import type { ProgressRow } from '../lib/types'

const NOW = Date.parse('2026-12-24T12:00:00.000Z')
const PAST = '2026-12-24T11:00:00.000Z'
const FUTURE = '2026-12-25T12:00:00.000Z'
const REAL_FUTURE = '2026-12-30T12:00:00.000Z'

function row(
  item_type: ProgressRow['item_type'],
  item_id: string,
  patch: Partial<ProgressRow> = {},
): ProgressRow {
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

describe('game pools', () => {
  it('buildReviewPool returns only due kanji and vocabulary, as playable items', () => {
    const pool = buildReviewPool(
      [
        row('kanji', '水', { due: PAST }),
        row('kanji', '日', { due: FUTURE }),
        row('vocab', '水曜日', { due: PAST }),
        row('vocab', '水道', { due: REAL_FUTURE }),
        row('kanji', '月', { state: 0, due: PAST }),
        row('kana', 'hiragana:あ', { due: PAST }),
      ],
      NOW,
    )
    expect(pool.map((item) => item.key).sort()).toEqual(['kanji:水', 'vocab:水曜日'])

    const kanji = pool.find((item) => item.key === 'kanji:水')
    expect(kanji).toEqual({
      key: 'kanji:水',
      item_type: 'kanji',
      item_id: '水',
      prompt: '水',
      expected: 'mizu',
      accepted: getKanji('水')?.accepted_romaji,
    })
    const word = pool.find((item) => item.key === 'vocab:水曜日')
    expect(word).toEqual({
      key: 'vocab:水曜日',
      item_type: 'vocab',
      item_id: '水曜日',
      prompt: '水曜日',
      expected: 'suiyōbi',
      accepted: getVocabulary('水曜日')?.accepted_romaji,
    })
  })

  it('buildFreePool includes every seen kanji and word, due or not, and nothing unseen', () => {
    const pool = buildFreePool([
      row('kanji', '水', { due: REAL_FUTURE }),
      row('kanji', '日', { state: 1, scheduled_days: 0, due: FUTURE }),
      row('vocab', '水曜日', { due: PAST }),
      row('vocab', '水道', { state: 0 }),
      row('kana', 'hiragana:あ'),
    ])
    expect(pool.map((item) => item.key).sort()).toEqual(['kanji:日', 'kanji:水', 'vocab:水曜日'])
  })

  it('buildNewPool keeps the chosen order, deduplicates and drops unknown kanji', () => {
    const pool = buildNewPool(['水', '日', '水', '龍', '', '月'])
    expect(pool.map((item) => item.key)).toEqual(['kanji:水', 'kanji:日', 'kanji:月'])
    expect(pool[0]).toMatchObject({ item_type: 'kanji', prompt: '水', expected: 'mizu' })
    expect(buildNewPool([])).toEqual([])
  })

  it('kanji and compound items use their own readings', () => {
    const mizu = getKanji('水')
    const wednesday = getVocabulary('水曜日')
    const aqueduct = getVocabulary('水道')
    if (!mizu || !wednesday || !aqueduct) throw new Error('catalog fixtures missing')
    expect(kanjiItem(mizu).accepted).toEqual(['mizu', 'sui'])
    expect(vocabItem(wednesday).accepted).toEqual(['suiyōbi', 'suiyoubi', 'suiyoobi'])
    expect(vocabItem(aqueduct).accepted).toEqual(['suidō', 'suidou', 'suidoo'])
    expect(kanjiItem(mizu).key).not.toBe(vocabItem(wednesday).key)
  })
})

describe('independent compound progress', () => {
  it('a due 水曜日 is reviewed without its kanji 水 and keeps its own FSRS row', () => {
    const rows = [
      row('kanji', '水', { due: REAL_FUTURE, scheduled_days: 30 }), // seen, not due
      row('vocab', '水曜日', { due: PAST, scheduled_days: 2 }), // seen, due
    ]
    const review = buildReviewPool(rows, NOW)
    expect(review.map((item) => item.key)).toEqual(['vocab:水曜日'])
    expect(review[0].accepted).not.toContain('mizu')
    expect(review[0].accepted).not.toContain('sui')

    // Free review still offers both, as separate elements.
    expect(buildFreePool(rows).map((item) => item.key).sort()).toEqual(['kanji:水', 'vocab:水曜日'])

    // Reverse the schedules: now only the kanji is due while the word is in learning.
    const after = [
      row('kanji', '水', { due: PAST, scheduled_days: 2 }),
      row('vocab', '水曜日', { due: FUTURE, state: 1, scheduled_days: 0 }),
    ]
    expect(buildReviewPool(after, NOW).map((item) => item.key)).toEqual(['kanji:水'])
  })
})

describe('kana pool (independent module)', () => {
  it('contains all 104 kana per script with the expected group sizes', () => {
    expect(buildKanaPool('hiragana', 'todos')).toHaveLength(104)
    expect(buildKanaPool('katakana', 'todos')).toHaveLength(104)
    expect(buildKanaPool('hiragana', 'seion')).toHaveLength(46)
    expect(buildKanaPool('hiragana', 'dakuten')).toHaveLength(20)
    expect(buildKanaPool('hiragana', 'handakuten')).toHaveLength(5)
    expect(buildKanaPool('hiragana', 'yoon')).toHaveLength(33)

    const all = buildKanaPool('hiragana', 'todos')
    expect(new Set(all.map((item) => item.key)).size).toBe(104)
    const first = kanaForScript('hiragana')[0]
    expect(all[0]).toEqual(kanaItem(first))
    expect(all.every((item) => item.item_type === 'kana' && item.key.startsWith('kana:hiragana:'))).toBe(true)
    expect(all.every((item) => item.accepted.includes(item.expected))).toBe(true)
  })

  it('keeps hiragana and katakana as separate elements', () => {
    const hira = buildKanaPool('hiragana', 'seion')
    const kata = buildKanaPool('katakana', 'seion')
    const hiraKeys = new Set(hira.map((item) => item.key))
    expect(kata.every((item) => !hiraKeys.has(item.key))).toBe(true)
    expect(kanaItem(kanaForScript('katakana', 'seion')[0]).key).toBe('kana:katakana:ア')
  })
})

describe('pickNextItem', () => {
  const pool = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }]

  it('never shows the same item twice in a row and still cycles through the pool', () => {
    let lastKey: string | null = null
    const seen = new Set<string>()
    for (let i = 0; i < 400; i++) {
      const next: { key: string } | null = pickNextItem(pool, lastKey)
      expect(next).not.toBeNull()
      if (lastKey !== null) expect(next?.key).not.toBe(lastKey)
      lastKey = next?.key ?? null
      seen.add(next?.key ?? '')
    }
    expect([...seen].sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('with two items alternates deterministically', () => {
    const two = [{ key: 'a' }, { key: 'b' }]
    const alwaysFirst = () => 0
    let lastKey: string | null = null
    const sequence: string[] = []
    for (let i = 0; i < 6; i++) {
      const next: { key: string } | null = pickNextItem(two, lastKey, alwaysFirst)
      sequence.push(next?.key ?? '')
      lastKey = next?.key ?? null
    }
    expect(sequence).toEqual(['a', 'b', 'a', 'b', 'a', 'b'])
  })

  it('clamps an rng returning 1 and allows any item as the first pick', () => {
    expect(pickNextItem(pool, null, () => 0)?.key).toBe('a')
    expect(pickNextItem(pool, null, () => 0.999999)?.key).toBe('d')
    expect(pickNextItem(pool, 'b', () => 0.999999)?.key).toBe('d')
    expect(pickNextItem(pool, null, () => 1)?.key).toBe('d')
    expect(pickNextItem(pool, 'd', () => 1)?.key).toBe('c')
    expect(pickNextItem(pool, null, () => -1)?.key).toBe('a')
  })

  it('returns the only item of a single-item pool and null for an empty pool', () => {
    expect(pickNextItem([{ key: 'solo' }], null)?.key).toBe('solo')
    expect(pickNextItem([{ key: 'solo' }], 'solo')?.key).toBe('solo')
    expect(pickNextItem([], null)).toBeNull()
    expect(pickNextItem([], 'a', () => 0)).toBeNull()
  })

  it('is generic over GameItem pools', () => {
    const items: GameItem[] = buildNewPool(['水', '日', '月', '火'])
    let lastKey: string | null = null
    for (let i = 0; i < 100; i++) {
      const next: GameItem | null = pickNextItem(items, lastKey)
      if (lastKey !== null) expect(next?.key).not.toBe(lastKey)
      lastKey = next?.key ?? null
    }
    expect(lastKey).not.toBeNull()
  })
})

const JLPT_RANK: Record<string, number> = { N5: 0, N4: 1, N3: 2, N2: 3, N1: 4 }

function rankOf(entry: (typeof ALL_KANJI)[number]): number {
  return entry.jlpt ? JLPT_RANK[entry.jlpt] : 5
}

describe('pickNewKanji (Aprender nuevos)', () => {
  it('offers 5 by default and supports 5 or 10', () => {
    expect(STUDY_COUNTS).toEqual([5, 10])
    expect(DEFAULT_STUDY_COUNT).toBe(5)
    expect(pickNewKanji(ALL_KANJI, [], 5)).toHaveLength(5)
    expect(pickNewKanji(ALL_KANJI, [], 10)).toHaveLength(10)
    expect(pickNewKanji(ALL_KANJI, [], 0)).toEqual([])
    expect(pickNewKanji(ALL_KANJI, [], -3)).toEqual([])
  })

  it('orders unseen kanji by JLPT N5→N1, then frequency, then catalog order', () => {
    const picked = pickNewKanji(ALL_KANJI, [], 25)
    for (let i = 1; i < picked.length; i++) {
      const previous = picked[i - 1]
      const current = picked[i]
      const rankDiff = rankOf(previous) - rankOf(current)
      expect(rankDiff).toBeLessThanOrEqual(0)
      if (rankDiff === 0) {
        const freqPrevious = previous.freq_kanjidic ?? Number.MAX_SAFE_INTEGER
        const freqCurrent = current.freq_kanjidic ?? Number.MAX_SAFE_INTEGER
        expect(freqPrevious).toBeLessThanOrEqual(freqCurrent)
      }
    }
    // With the full catalog the first picks are always N5 kanji.
    expect(picked.slice(0, 5).every((entry) => entry.jlpt === 'N5')).toBe(true)
  })

  it('skips kanji that already have a progress row', () => {
    const first = pickNewKanji(ALL_KANJI, [], 5)
    const progress = first.map((entry) => ({ item_type: 'kanji' as const, item_id: entry.id }))
    const second = pickNewKanji(ALL_KANJI, progress, 5)
    expect(second).toHaveLength(5)
    const firstIds = new Set(first.map((entry) => entry.id))
    expect(second.every((entry) => !firstIds.has(entry.id))).toBe(true)
  })

  it('does not treat vocabulary or kana progress as studied kanji', () => {
    const first = pickNewKanji(ALL_KANJI, [], 5)
    const progress = [
      { item_type: 'vocab' as const, item_id: first[0].id },
      { item_type: 'kana' as const, item_id: `kanji:${first[0].id}` },
    ]
    expect(pickNewKanji(ALL_KANJI, progress, 5).map((entry) => entry.id)).toEqual(
      first.map((entry) => entry.id),
    )
  })

  it('returns fewer entries when fewer unseen kanji remain', () => {
    const subset = ALL_KANJI.slice(0, 12)
    expect(pickNewKanji(subset, [], 5)).toHaveLength(5)
    expect(pickNewKanji(subset, [], 10)).toHaveLength(10)
    const small = subset.slice(0, 3)
    expect(pickNewKanji(small, [], 5).map((entry) => entry.id).sort()).toEqual(
      small.map((entry) => entry.id).sort(),
    )

    const allSeen = ALL_KANJI.map((entry) => ({ item_type: 'kanji' as const, item_id: entry.id }))
    expect(pickNewKanji(ALL_KANJI, allSeen, 5)).toEqual([])
    expect(pickNewKanji(ALL_KANJI, allSeen, 10)).toEqual([])
  })

  it('catalog has enough unseen kanji for full 10-card sessions', () => {
    const progress = ALL_KANJI.slice(0, ALL_KANJI.length - 10).map((entry) => ({
      item_type: 'kanji' as const,
      item_id: entry.id,
    }))
    expect(pickNewKanji(ALL_KANJI, progress, 10)).toHaveLength(10)
    expect(pickNewKanji(ALL_KANJI, progress, 10).every((entry) => ALL_KANJI.includes(entry))).toBe(true)
    expect(ALL_VOCABULARY.length).toBeGreaterThan(0)
  })
})
