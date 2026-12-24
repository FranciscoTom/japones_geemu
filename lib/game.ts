/**
 * Game pools and item selection. All pools cycle: an item may reappear later
 * in the same game, but never twice in a row.
 */
import { getKanji, getVocabulary, kanaForScript } from './catalog'
import { isDue, isSeen, progressKey } from './progress'
import type {
  ItemType,
  KanaEntry,
  KanaFilter,
  KanaScript,
  KanjiEntry,
  ProgressRow,
  VocabularyEntry,
} from './types'

export const LAST_SUMMARY_KEY = 'japo:last-summary'

export interface GameItem {
  /** `${item_type}:${item_id}` — unique inside a game. */
  key: string
  item_type: ItemType
  item_id: string
  /** Japanese character, word or kana shown to the player. */
  prompt: string
  /** Preferred romaji shown as the correct answer. */
  expected: string
  /** Every spelling accepted for this element (own reading for compounds). */
  accepted: readonly string[]
}

export function kanjiItem(kanji: KanjiEntry): GameItem {
  return {
    key: progressKey('kanji', kanji.id),
    item_type: 'kanji',
    item_id: kanji.id,
    prompt: kanji.id,
    expected: kanji.primary_romaji,
    accepted: kanji.accepted_romaji,
  }
}

export function vocabItem(vocabulary: VocabularyEntry): GameItem {
  return {
    key: progressKey('vocab', vocabulary.id),
    item_type: 'vocab',
    item_id: vocabulary.id,
    prompt: vocabulary.id,
    expected: vocabulary.primary_romaji,
    accepted: vocabulary.accepted_romaji,
  }
}

export function kanaItem(entry: KanaEntry): GameItem {
  return {
    key: progressKey('kana', entry.id),
    item_type: 'kana',
    item_id: entry.id,
    prompt: entry.kana,
    expected: entry.romaji,
    accepted: entry.accepted_romaji,
  }
}

function itemFromProgressRow(row: ProgressRow): GameItem | null {
  if (row.item_type === 'kanji') {
    const kanji = getKanji(row.item_id)
    return kanji ? kanjiItem(kanji) : null
  }
  if (row.item_type === 'vocab') {
    const vocabulary = getVocabulary(row.item_id)
    return vocabulary ? vocabItem(vocabulary) : null
  }
  return null
}

function sortByKey(items: GameItem[]): GameItem[] {
  return items.sort((a, b) => a.key.localeCompare(b.key))
}

/** Repaso: kanji and compounds whose FSRS due date has arrived. */
export function buildReviewPool(rows: readonly ProgressRow[], now = Date.now()): GameItem[] {
  const items: GameItem[] = []
  for (const row of rows) {
    if (!isDue(row, now)) continue
    const item = itemFromProgressRow(row)
    if (item) items.push(item)
  }
  return sortByKey(items)
}

/** Repaso libre: everything already seen (kanji and compounds), due or not. */
export function buildFreePool(rows: readonly ProgressRow[]): GameItem[] {
  const items: GameItem[] = []
  for (const row of rows) {
    if (!isSeen(row)) continue
    const item = itemFromProgressRow(row)
    if (item) items.push(item)
  }
  return sortByKey(items)
}

/** Aprender nuevos: the kanji chosen on /estudiar, in the given order. */
export function buildNewPool(kanjiIds: readonly string[]): GameItem[] {
  const items: GameItem[] = []
  const seen = new Set<string>()
  for (const id of kanjiIds) {
    if (seen.has(id)) continue
    const kanji = getKanji(id)
    if (!kanji) continue
    seen.add(id)
    items.push(kanjiItem(kanji))
  }
  return items
}

/** Kana module: one script, optionally only one group (seion, dakuten, ...). */
export function buildKanaPool(script: KanaScript, group: KanaFilter = 'todos'): GameItem[] {
  return kanaForScript(script, group).map(kanaItem)
}

/**
 * Pick the next item at random, excluding the item just answered so it never
 * repeats consecutively. A single-item pool necessarily returns that item.
 */
export function pickNextItem<T extends { key: string }>(
  pool: readonly T[],
  lastKey: string | null,
  rng: () => number = Math.random,
): T | null {
  if (pool.length === 0) return null
  const candidates =
    lastKey === null || pool.length === 1 ? pool : pool.filter((item) => item.key !== lastKey)
  if (candidates.length === 0) return pool[0]
  const raw = Math.floor(rng() * candidates.length)
  const index = Math.min(candidates.length - 1, Math.max(0, raw))
  return candidates[index]
}
