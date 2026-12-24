/**
 * Validation and SQL generation for importing `final-fantasy-vi` kanji tags
 * from an editor-supplied JSON or CSV source.
 *
 * Nothing here invents data: every entry must bring (or receive via
 * --provenance) a non-empty provenance string, a unique positive integer order
 * and a kanji that belongs to the 2,136 Jōyō catalog. The production catalog
 * ships with zero `final-fantasy-vi` rows; this tool only prepares a new
 * migration from a source the operator provides.
 */

export const FFVI_TAG = 'final-fantasy-vi'
export const MAX_ORDER = 2_147_483_647 // PostgreSQL integer
export const MAX_PROVENANCE_LENGTH = 500

export type FfviFormat = 'json' | 'csv'

export interface FfviEntry {
  kanji: string
  order: number
  provenance: string
}

export interface FfviParseOptions {
  /** The 2,136 Jōyō kanji; every imported kanji must be one of these. */
  joyo: ReadonlySet<string>
  /** Provenance used for rows that do not include their own. */
  defaultProvenance?: string
}

export class FfviImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FfviImportError'
  }
}

function normalizeProvenance(value: unknown, fallback: string | undefined, label: string): string {
  const fromRow = typeof value === 'string' ? value : ''
  const fromFallback = fallback ?? ''
  const provenance = (fromRow.trim() || fromFallback.trim()).replace(/\s+/g, ' ')
  if (!provenance) {
    throw new FfviImportError(
      `${label}: provenance is required (in the row or with --provenance). The importer never invents a source.`,
    )
  }
  if (provenance.length > MAX_PROVENANCE_LENGTH) {
    throw new FfviImportError(
      `${label}: provenance is too long (${provenance.length} > ${MAX_PROVENANCE_LENGTH} characters).`,
    )
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(provenance)) {
    throw new FfviImportError(`${label}: provenance contains control characters.`)
  }
  return provenance
}

function parseOrder(value: unknown, label: string): number {
  let order: number
  if (typeof value === 'number') {
    order = value
  } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    order = Number(value.trim())
  } else {
    throw new FfviImportError(`${label}: order must be a positive integer.`)
  }
  if (!Number.isSafeInteger(order) || order < 1 || order > MAX_ORDER) {
    throw new FfviImportError(
      `${label}: order must be an integer between 1 and ${MAX_ORDER} (got ${String(value)}).`,
    )
  }
  return order
}

function parseKanji(value: unknown, joyo: ReadonlySet<string>, label: string): string {
  if (typeof value !== 'string') {
    throw new FfviImportError(`${label}: kanji must be a single Jōyō character.`)
  }
  const kanji = value.trim()
  if ([...kanji].length !== 1) {
    throw new FfviImportError(`${label}: kanji must be a single character (got "${kanji}").`)
  }
  if (!joyo.has(kanji)) {
    throw new FfviImportError(`${label}: "${kanji}" is not one of the 2,136 Jōyō kanji.`)
  }
  return kanji
}

interface RawRow {
  kanji: unknown
  order: unknown
  provenance: unknown
}

function validateEntries(rows: readonly RawRow[], options: FfviParseOptions): FfviEntry[] {
  if (rows.length === 0) {
    throw new FfviImportError('No entries found: refusing to generate an empty import.')
  }
  const entries: FfviEntry[] = []
  const seenKanji = new Map<string, number>()
  const seenOrder = new Map<number, number>()
  rows.forEach((row, index) => {
    const label = `Row ${index + 1}`
    const kanji = parseKanji(row.kanji, options.joyo, label)
    const previousKanji = seenKanji.get(kanji)
    if (previousKanji !== undefined) {
      throw new FfviImportError(
        `${label}: kanji "${kanji}" is duplicated (first seen in row ${previousKanji}).`,
      )
    }
    const order = parseOrder(row.order, label)
    const previousOrder = seenOrder.get(order)
    if (previousOrder !== undefined) {
      throw new FfviImportError(
        `${label}: order ${order} is duplicated (first used in row ${previousOrder}).`,
      )
    }
    const provenance = normalizeProvenance(row.provenance, options.defaultProvenance, label)
    seenKanji.set(kanji, index + 1)
    seenOrder.set(order, index + 1)
    entries.push({ kanji, order, provenance })
  })
  return entries
}

/** Parse a JSON array of `{ kanji, order, provenance? }` or `{ entries: [...] }`. */
export function parseFfviJson(text: string, options: FfviParseOptions): FfviEntry[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new FfviImportError(`Invalid JSON: ${(error as Error).message}`)
  }
  let list: unknown
  if (Array.isArray(parsed)) {
    list = parsed
  } else if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as { entries?: unknown }).entries)
  ) {
    list = (parsed as { entries: unknown[] }).entries
  } else {
    throw new FfviImportError(
      'JSON must be an array of entries or an object with an "entries" array.',
    )
  }
  const rows = (list as unknown[]).map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new FfviImportError(`Row ${index + 1}: each entry must be an object.`)
    }
    const record = item as Record<string, unknown>
    return { kanji: record.kanji, order: record.order, provenance: record.provenance }
  })
  return validateEntries(rows, options)
}

/** RFC-4180-style CSV parser (quoted fields, doubled quotes, CRLF or LF). */
export function parseCsvRows(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let fieldStarted = false
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"' && !fieldStarted) {
      inQuotes = true
      fieldStarted = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
      fieldStarted = false
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1
      row.push(field)
      field = ''
      fieldStarted = false
      rows.push(row)
      row = []
    } else {
      field += ch
      fieldStarted = true
    }
  }
  if (inQuotes) throw new FfviImportError('Invalid CSV: unterminated quoted field.')
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''))
}

/**
 * Parse CSV with a header row containing `kanji` and `order` and optionally
 * `provenance` (column order is free; default provenance may come from the CLI).
 */
export function parseFfviCsv(text: string, options: FfviParseOptions): FfviEntry[] {
  const table = parseCsvRows(text)
  if (table.length === 0) throw new FfviImportError('Invalid CSV: the file is empty.')
  const header = table[0].map((cell) => cell.trim().toLowerCase())
  const allowed = new Set(['kanji', 'order', 'provenance'])
  const unexpected = header.filter((cell) => !allowed.has(cell))
  if (unexpected.length > 0) {
    throw new FfviImportError(
      `Invalid CSV header: unexpected column(s) ${unexpected.map((name) => `"${name}"`).join(', ')}; allowed columns are kanji, order and provenance.`,
    )
  }
  const kanjiIndex = header.indexOf('kanji')
  const orderIndex = header.indexOf('order')
  const provenanceIndex = header.indexOf('provenance')
  for (const name of ['kanji', 'order', 'provenance'] as const) {
    if (header.filter((cell) => cell === name).length > 1) {
      throw new FfviImportError(`Invalid CSV header: column "${name}" appears more than once.`)
    }
  }
  if (kanjiIndex === -1 || orderIndex === -1) {
    throw new FfviImportError('Invalid CSV header: "kanji" and "order" columns are required.')
  }
  const rows = table.slice(1).map((cells, index) => {
    const label = `Row ${index + 1}`
    if (cells.length !== header.length) {
      throw new FfviImportError(
        `${label}: expected ${header.length} columns, found ${cells.length}.`,
      )
    }
    return {
      kanji: cells[kanjiIndex],
      order: cells[orderIndex],
      provenance: provenanceIndex === -1 ? undefined : cells[provenanceIndex],
    }
  })
  return validateEntries(rows, options)
}

export function parseFfvi(
  text: string,
  format: FfviFormat,
  options: FfviParseOptions,
): FfviEntry[] {
  return format === 'json' ? parseFfviJson(text, options) : parseFfviCsv(text, options)
}

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/**
 * SQL for a NEW migration. Rows are emitted in ascending `order`, which is
 * stored as sort_order. Plain inserts: re-importing the same kanji fails
 * loudly instead of silently overwriting the previous source.
 */
export function buildFfviSql(entries: readonly FfviEntry[], generatedAt = new Date()): string {
  if (entries.length === 0) {
    throw new FfviImportError('Refusing to generate SQL for an empty import.')
  }
  const sorted = [...entries].sort((a, b) => a.order - b.order)
  const values = sorted.map(
    (entry) =>
      `  (${sqlLiteral(entry.kanji)}, ${sqlLiteral(FFVI_TAG)}, ${sqlLiteral(entry.provenance)}, ${entry.order})`,
  )
  return [
    `-- Generated by scripts/import-ffvi.mjs at ${generatedAt.toISOString()}.`,
    `-- Tag: ${FFVI_TAG}; ${sorted.length} kanji in the order supplied by the source data.`,
    '-- Provenance comes from the import file/CLI; review it before applying this migration.',
    '-- The bundled catalog itself makes no claim about Final Fantasy VI.',
    'insert into public.kanji_tags (kanji_id, tag, provenance, sort_order) values',
    `${values.join(',\n')};`,
    '',
  ].join('\n')
}
