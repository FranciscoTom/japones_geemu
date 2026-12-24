/**
 * Game pools, item selection and session-end helpers. Every pool is played in
 * shuffled rounds without replacement; wrong answers are reinforced first.
 */
import { getKanji, getVocabulary, kanaForScript } from './catalog'
import { isDue, isSeen, progressKey } from './progress'
import { remainingSecondsAt } from './timer'
import type {
  GameMode,
  ItemType,
  KanaEntry,
  KanaFilter,
  KanaScript,
  KanjiEntry,
  ProgressRow,
  SessionItemType,
  SessionSummary,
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

function shuffledKeys(keys: readonly string[], rng: () => number): string[] {
  const out = [...keys]
  for (let i = out.length - 1; i > 0; i--) {
    const raw = Math.floor(rng() * (i + 1))
    const j = Math.min(i, Math.max(0, raw))
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out
}

/** Shuffle without letting the first item repeat the one just answered. */
function shuffledAfter(
  keys: readonly string[],
  previous: string | null,
  rng: () => number,
): string[] {
  const out = shuffledKeys(keys, rng)
  if (out.length > 1 && out[0] === previous) {
    const raw = Math.floor(rng() * (out.length - 1))
    const j = 1 + Math.min(out.length - 2, Math.max(0, raw))
    const tmp = out[0]
    out[0] = out[j]
    out[j] = tmp
  }
  return out
}

export interface GamePicker<T extends { key: string }> {
  /** Return the current item, selecting the first one on the first call. */
  next(): T | null
  /** Record the answer for the current item and move to the next stage. */
  answer(correct: boolean): void
}

/**
 * Round-based selector shared by every game mode.
 *
 * - Each full round is a shuffled pass over every item (random order, no
 *   replacement).
 * - After a round, wrong answers get priority in shuffled reinforcement sweeps.
 *   A correct answer retires an item from the pending-error list.
 * - When no errors remain, a new shuffled full round starts. Wrong answers
 *   during that round are queued for reinforcement after the round ends, so
 *   every item appears before any repeat. A single-item pool necessarily
 *   repeats that item.
 */
export function createGamePicker<T extends { key: string }>(
  pool: readonly T[],
  rng: () => number = Math.random,
): GamePicker<T> {
  const byKey = new Map<string, T>()
  for (const item of pool) {
    if (!byKey.has(item.key)) byKey.set(item.key, item)
  }
  const keys = [...byKey.keys()]
  const errors = new Set<string>()
  let currentKey: string | null = null
  let source: 'round' | 'reinforce' = 'round'
  let roundQueue: string[] = []
  let reinforceQueue: string[] = []
  let lastKey: string | null = null
  let started = false

  function startRound() {
    source = 'round'
    roundQueue = shuffledAfter(keys, lastKey, rng)
    reinforceQueue = []
  }

  function startReinforce() {
    source = 'reinforce'
    reinforceQueue = shuffledAfter([...errors], lastKey, rng)
  }

  function next(): T | null {
    if (keys.length === 0) return null
    if (currentKey !== null) return byKey.get(currentKey) ?? null
    if (!started) {
      started = true
      startRound()
    }
    if (source === 'reinforce') {
      if (errors.size === 0) startRound()
      else if (reinforceQueue.length === 0) startReinforce()
    } else if (roundQueue.length === 0) {
      if (errors.size > 0) startReinforce()
      else startRound()
    }
    const key = source === 'reinforce' ? reinforceQueue.shift() : roundQueue.shift()
    if (key === undefined) return null
    currentKey = key
    lastKey = key
    return byKey.get(key) ?? null
  }

  function answer(correct: boolean) {
    if (currentKey === null) return
    if (source === 'reinforce') {
      if (correct) errors.delete(currentKey)
    } else if (!correct) {
      errors.add(currentKey)
    }
    currentKey = null
  }

  return { next, answer }
}

export interface SessionStats {
  total: number
  correct: number
  wrong: number
  keys: Set<string>
}

export function createSessionStats(): SessionStats {
  return { total: 0, correct: 0, wrong: 0, keys: new Set<string>() }
}

export function addSessionAnswer(stats: SessionStats, key: string, correct: boolean): void {
  stats.total += 1
  if (correct) stats.correct += 1
  else stats.wrong += 1
  stats.keys.add(key)
}

export interface SessionFinishPayload {
  status: 'completada'
  elapsed_seconds: number
  remaining_seconds: number
  total_answers: number
  correct_answers: number
  wrong_answers: number
  unique_items: number
  ended_at: string
}

/** Payload for `finishSession` plus the summary stored for `/resumen`. */
export function buildFinishOutcome(input: {
  sessionId: string
  mode: GameMode
  itemType: SessionItemType
  plannedSeconds: number
  startedAt: string
  deadlineMs: number
  endedAtMs: number
  stats: SessionStats
}): { finish: SessionFinishPayload; summary: SessionSummary } {
  const { stats } = input
  const elapsedSeconds = Math.max(
    0,
    Math.round((input.endedAtMs - Date.parse(input.startedAt)) / 1000),
  )
  const remainingSeconds = remainingSecondsAt(input.deadlineMs, input.endedAtMs)
  const endedAt = new Date(input.endedAtMs).toISOString()
  const finish: SessionFinishPayload = {
    status: 'completada',
    elapsed_seconds: elapsedSeconds,
    remaining_seconds: remainingSeconds,
    total_answers: stats.total,
    correct_answers: stats.correct,
    wrong_answers: stats.wrong,
    unique_items: stats.keys.size,
    ended_at: endedAt,
  }
  const summary: SessionSummary = {
    sessionId: input.sessionId,
    mode: input.mode,
    itemType: input.itemType,
    plannedSeconds: input.plannedSeconds,
    elapsedSeconds,
    remainingSeconds,
    totalAnswers: stats.total,
    correctAnswers: stats.correct,
    wrongAnswers: stats.wrong,
    uniqueItems: stats.keys.size,
    startedAt: input.startedAt,
    endedAt,
  }
  return { finish, summary }
}

/** A session may accept/record answers only while playing and not ending. */
export function canAcceptAnswer(phase: string, busy: boolean, ended: boolean): boolean {
  return phase === 'playing' && !busy && !ended
}

/** Claim the one allowed finalization (timer expiry or manual stop). */
export function claimFinish(state: { current: boolean }): boolean {
  if (state.current) return false
  state.current = true
  return true
}
