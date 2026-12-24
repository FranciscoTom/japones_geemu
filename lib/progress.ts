/**
 * Progress helpers. Status always derives from the FSRS card (state and
 * scheduled interval), never from a fixed number of correct answers.
 */
import type { KanaScript, ProgressRow } from './types'

export type ProgressStatus = 'pendiente' | 'aprendizaje' | 'revision' | 'estable'

/** A Review card scheduled 21+ days ahead is considered stable. */
export const STABLE_INTERVAL_DAYS = 21

export const PROGRESS_STATUS_LABELS: Record<ProgressStatus, string> = {
  pendiente: 'Pendiente',
  aprendizaje: 'En aprendizaje',
  revision: 'En revisión',
  estable: 'Estable',
}

/**
 * - no row / New state → pendiente
 * - Learning or Relearning → aprendizaje
 * - Review with scheduled interval < 21 days → revision
 * - Review with scheduled interval ≥ 21 days → estable
 */
export function progressStatus(
  row: Pick<ProgressRow, 'state' | 'scheduled_days'> | null | undefined,
): ProgressStatus {
  if (!row || row.state === 0) return 'pendiente'
  if (row.state === 1 || row.state === 3) return 'aprendizaje'
  if (row.scheduled_days < STABLE_INTERVAL_DAYS) return 'revision'
  return 'estable'
}

export function isSeen(row: Pick<ProgressRow, 'state'> | null | undefined): boolean {
  return !!row && row.state !== 0
}

export function isDue(
  row: Pick<ProgressRow, 'state' | 'due'> | null | undefined,
  now = Date.now(),
): boolean {
  if (!row || row.state === 0 || !row.due) return false
  const due = Date.parse(row.due)
  return Number.isFinite(due) && due <= now
}

export function progressKey(itemType: string, itemId: string): string {
  return `${itemType}:${itemId}`
}

export interface TypeSummary {
  total: number
  seen: number
  pending: number
  due: number
  aprendizaje: number
  revision: number
  estable: number
}

export interface ProgressSummary {
  kanji: TypeSummary
  vocab: TypeSummary
  seenTotal: number
  dueTotal: number
  stableTotal: number
}

export interface SummaryUniverse {
  kanjiTotal: number
  vocabTotal: number
  /** Optional catalog membership; rows outside the catalog are ignored. */
  kanjiIds?: ReadonlySet<string>
  vocabIds?: ReadonlySet<string>
}

function emptyTypeSummary(total: number): TypeSummary {
  return { total, seen: 0, pending: total, due: 0, aprendizaje: 0, revision: 0, estable: 0 }
}

function addRow(bucket: TypeSummary, row: ProgressRow, now: number): void {
  if (row.state === 0) return
  const status = progressStatus(row)
  bucket.seen += 1
  if (status === 'aprendizaje' || status === 'revision' || status === 'estable') {
    bucket[status] += 1
  }
  if (isDue(row, now)) bucket.due += 1
}

/** Aggregate per-user rows into the counts shown on Inicio and Progreso. */
export function summarizeProgress(
  rows: readonly ProgressRow[],
  universe: SummaryUniverse,
  now = Date.now(),
): ProgressSummary {
  const kanji = emptyTypeSummary(universe.kanjiTotal)
  const vocab = emptyTypeSummary(universe.vocabTotal)
  for (const row of rows) {
    if (row.item_type === 'kanji') {
      if (!universe.kanjiIds || universe.kanjiIds.has(row.item_id)) addRow(kanji, row, now)
    } else if (row.item_type === 'vocab') {
      if (!universe.vocabIds || universe.vocabIds.has(row.item_id)) addRow(vocab, row, now)
    }
  }
  kanji.pending = Math.max(0, kanji.total - kanji.seen)
  vocab.pending = Math.max(0, vocab.total - vocab.seen)
  return {
    kanji,
    vocab,
    seenTotal: kanji.seen + vocab.seen,
    dueTotal: kanji.due + vocab.due,
    stableTotal: kanji.estable + vocab.estable,
  }
}

export interface KanaSummary {
  total: number
  seen: number
  due: number
  aprendizaje: number
  revision: number
  estable: number
}

/** Kana progress for one script (kana stays independent from the main progress). */
export function summarizeKana(
  rows: readonly ProgressRow[],
  script: KanaScript,
  total: number,
  now = Date.now(),
): KanaSummary {
  const bucket = emptyTypeSummary(total)
  const prefix = `${script}:`
  for (const row of rows) {
    if (row.item_type === 'kana' && row.item_id.startsWith(prefix)) addRow(bucket, row, now)
  }
  return {
    total,
    seen: bucket.seen,
    due: bucket.due,
    aprendizaje: bucket.aprendizaje,
    revision: bucket.revision,
    estable: bucket.estable,
  }
}
