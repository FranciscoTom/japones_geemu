/**
 * Read-only access to the bundled catalog (same rows that seed PostgreSQL).
 * The catalog is imported statically so lookups are synchronous and work
 * offline; per-user progress always comes from the Data API.
 */
import rawCatalog from '../data/catalog/catalog.json'
import type {
  CatalogFile,
  KanaEntry,
  KanaFilter,
  KanaScript,
  KanjiEntry,
  VocabularyEntry,
} from './types'

export const catalog = rawCatalog as unknown as CatalogFile

const kanjiById = new Map<string, KanjiEntry>()
const vocabularyById = new Map<string, VocabularyEntry>()
const kanaByKey = new Map<string, KanaEntry>()
const kanaByScript = new Map<KanaScript, KanaEntry[]>()
const examplesByKanji = new Map<string, VocabularyEntry[]>()

for (const entry of catalog.kanji) {
  kanjiById.set(entry.id, entry)
  examplesByKanji.set(entry.id, [])
}
for (const entry of catalog.vocabulary) {
  vocabularyById.set(entry.id, entry)
}
for (const entry of catalog.kana) {
  kanaByKey.set(`${entry.script}:${entry.kana}`, entry)
  const list = kanaByScript.get(entry.script) ?? []
  list.push(entry)
  kanaByScript.set(entry.script, list)
}
for (const list of kanaByScript.values()) {
  list.sort((a, b) => a.sort_order - b.sort_order)
}
for (const link of [...catalog.kanji_vocabulary].sort((a, b) => a.sort_order - b.sort_order)) {
  const word = vocabularyById.get(link.vocabulary_id)
  if (word) examplesByKanji.get(link.kanji_id)?.push(word)
}

export function getKanji(id: string): KanjiEntry | undefined {
  return kanjiById.get(id)
}

export function getVocabulary(word: string): VocabularyEntry | undefined {
  return vocabularyById.get(word)
}

/** Compound examples for a kanji, already ordered (2–3 when the sources offer them). */
export function examplesForKanji(id: string): VocabularyEntry[] {
  return examplesByKanji.get(id) ?? []
}

export function getKana(script: KanaScript, kana: string): KanaEntry | undefined {
  return kanaByKey.get(`${script}:${kana}`)
}

export function getKanaById(id: string): KanaEntry | undefined {
  const [script, ...rest] = id.split(':')
  if (script !== 'hiragana' && script !== 'katakana') return undefined
  return getKana(script, rest.join(':'))
}

/** Kana of one script, optionally filtered by group, in catalog order. */
export function kanaForScript(script: KanaScript, group: KanaFilter = 'todos'): KanaEntry[] {
  const list = kanaByScript.get(script) ?? []
  return group === 'todos' ? [...list] : list.filter((entry) => entry.kana_group === group)
}

export const ALL_KANJI: readonly KanjiEntry[] = catalog.kanji
export const ALL_VOCABULARY: readonly VocabularyEntry[] = catalog.vocabulary
export const KANJI_IDS: ReadonlySet<string> = new Set(kanjiById.keys())
export const VOCAB_IDS: ReadonlySet<string> = new Set(vocabularyById.keys())
export const CATALOG_UNIVERSE = {
  kanjiTotal: ALL_KANJI.length,
  vocabTotal: ALL_VOCABULARY.length,
  kanjiIds: KANJI_IDS,
  vocabIds: VOCAB_IDS,
}
