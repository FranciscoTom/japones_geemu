/**
 * Selection of unseen kanji for the "Aprender nuevos" activity.
 */
import type { KanjiEntry, ProgressRow } from './types'

export const STUDY_COUNTS = [5, 10] as const
export type StudyCount = (typeof STUDY_COUNTS)[number]
export const DEFAULT_STUDY_COUNT: StudyCount = 5

const JLPT_ORDER: Record<string, number> = { N5: 0, N4: 1, N3: 2, N2: 3, N1: 4 }
const NO_JLPT = 5
const NO_FREQUENCY = Number.MAX_SAFE_INTEGER

/**
 * Unseen kanji ordered by study convenience: JLPT level N5 → N1 (unknown
 * last), then KANJIDIC2 frequency rank (unknown last), then catalog order.
 * Returns at most `count` entries; fewer when fewer unseen kanji remain.
 */
export function pickNewKanji(
  kanji: readonly KanjiEntry[],
  progress: readonly Pick<ProgressRow, 'item_type' | 'item_id'>[],
  count: number,
): KanjiEntry[] {
  const seen = new Set(
    progress.filter((row) => row.item_type === 'kanji').map((row) => row.item_id),
  )
  const ranked = kanji
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => !seen.has(entry.id))
    .sort((a, b) => {
      const jlptA = a.entry.jlpt ? (JLPT_ORDER[a.entry.jlpt] ?? NO_JLPT) : NO_JLPT
      const jlptB = b.entry.jlpt ? (JLPT_ORDER[b.entry.jlpt] ?? NO_JLPT) : NO_JLPT
      if (jlptA !== jlptB) return jlptA - jlptB
      const freqA = a.entry.freq_kanjidic ?? NO_FREQUENCY
      const freqB = b.entry.freq_kanjidic ?? NO_FREQUENCY
      if (freqA !== freqB) return freqA - freqB
      return a.index - b.index
    })
  const take = Math.max(0, Math.min(Math.floor(count), ranked.length))
  return ranked.slice(0, take).map(({ entry }) => entry)
}
