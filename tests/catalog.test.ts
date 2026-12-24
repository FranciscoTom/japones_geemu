import { describe, expect, it } from 'vitest'
import {
  ALL_KANJI,
  ALL_VOCABULARY,
  CATALOG_UNIVERSE,
  KANJI_IDS,
  VOCAB_IDS,
  catalog,
  examplesForKanji,
  getKana,
  getKanaById,
  getKanji,
  getVocabulary,
  kanaForScript,
} from '../lib/catalog'
 

const VALID_GRADES = new Set([1, 2, 3, 4, 5, 6, 8])
const KANA_GROUPS = new Set(['seion', 'dakuten', 'handakuten', 'yoon'])
const KANA_SCRIPTS = new Set(['hiragana', 'katakana'])

describe('kanji catalog', () => {
  it('contains exactly 2,136 unique Jōyō kanji', () => {
    expect(ALL_KANJI).toHaveLength(2136)
    const ids = ALL_KANJI.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(2136)
    expect(KANJI_IDS.size).toBe(2136)
    expect(CATALOG_UNIVERSE.kanjiTotal).toBe(2136)
  })

  it('every id is a single character and every entry has usable learning data', () => {
    const problems: string[] = []
    for (const entry of ALL_KANJI) {
      if ([...entry.id].length !== 1) problems.push(`id not one character: ${entry.id}`)
      if (!VALID_GRADES.has(entry.grade)) problems.push(`${entry.id}: grade ${entry.grade}`)
      if (!(entry.stroke_count > 0)) problems.push(`${entry.id}: strokes`)
      if (!(entry.radical_number >= 1 && entry.radical_number <= 214)) problems.push(`${entry.id}: radical`)
      if (entry.meanings_es.length === 0 || entry.meanings_es.some((m) => !m.trim())) {
        problems.push(`${entry.id}: meanings_es`)
      }
      if (entry.accepted_romaji.length === 0) problems.push(`${entry.id}: accepted_romaji empty`)
      if (!entry.accepted_romaji.includes(entry.primary_romaji)) {
        problems.push(`${entry.id}: primary_romaji not accepted`)
      }
      for (const reading of [...entry.onyomi, ...entry.kunyomi]) {
        if (!reading.trim()) problems.push(`${entry.id}: blank reading`)
      }
      if (entry.onyomi.length + entry.kunyomi.length === 0) problems.push(`${entry.id}: no readings`)
    }
    expect(problems).toEqual([])
  })

  it('has Spanish meanings and not a single invented extra kanji', () => {
    // Spot checks against the audited source rows.
    const mizu = getKanji('水')
    expect(mizu).toMatchObject({
      id: '水',
      primary_reading: 'みず',
      primary_romaji: 'mizu',
      secondary_romaji: ['sui'],
      accepted_romaji: ['mizu', 'sui'],
      grade: 1,
      stroke_count: 4,
      jlpt: 'N5',
    })
    expect(mizu?.meanings_es).toEqual(['agua'])
    expect(getKanji('龍')).toBeUndefined()
    expect(getKanji('水火')).toBeUndefined()
  })
})

describe('vocabulary catalog', () => {
  it('contains 5,058 unique multi-character words with readings and meanings', () => {
    expect(ALL_VOCABULARY).toHaveLength(5058)
    expect(new Set(ALL_VOCABULARY.map((entry) => entry.id)).size).toBe(5058)
    expect(VOCAB_IDS.size).toBe(5058)
    expect(CATALOG_UNIVERSE.vocabTotal).toBe(5058)

    const problems: string[] = []
    for (const word of ALL_VOCABULARY) {
      if ([...word.id].length < 2) problems.push(`${word.id}: not a compound id`)
      if (!word.reading_kana.trim()) problems.push(`${word.id}: reading`)
      if (!word.primary_romaji.trim()) problems.push(`${word.id}: primary_romaji`)
      if (!word.accepted_romaji.includes(word.primary_romaji)) problems.push(`${word.id}: primary not accepted`)
      if (word.meanings_es.length === 0 || word.meanings_es.some((meaning) => !meaning.trim())) {
        problems.push(`${word.id}: meanings_es`)
      }
    }
    expect(problems).toEqual([])
  })

  it('stores the accepted romaji variants of compound readings', () => {
    expect(getVocabulary('水曜日')).toMatchObject({
      primary_romaji: 'suiyōbi',
      accepted_romaji: ['suiyōbi', 'suiyoubi', 'suiyoobi'],
    })
    expect(getVocabulary('水道')?.accepted_romaji).toEqual(['suidō', 'suidou', 'suidoo'])
    expect(getVocabulary('女王')?.accepted_romaji).toEqual(['jōu', 'joou'])
    expect(getVocabulary('学校')?.accepted_romaji).toEqual(['gakkō', 'gakkou', 'gakkoo'])
    expect(getVocabulary('東京')?.accepted_romaji).toEqual(['tōkyō', 'toukyou', 'tookyoo'])
    expect(getVocabulary('水')).toBeUndefined()
  })
})

describe('kanji ↔ vocabulary examples', () => {
  it('5,819 links reference existing kanji and vocabulary, at most 3 per kanji', () => {
    expect(catalog.kanji_vocabulary).toHaveLength(5819)
    const perKanji = new Map<string, number[]>()
    for (const link of catalog.kanji_vocabulary) {
      expect(KANJI_IDS.has(link.kanji_id), `unknown kanji ${link.kanji_id}`).toBe(true)
      expect(VOCAB_IDS.has(link.vocabulary_id), `unknown word ${link.vocabulary_id}`).toBe(true)
      expect(link.sort_order).toBeGreaterThanOrEqual(1)
      expect(link.sort_order).toBeLessThanOrEqual(3)
      const orders = perKanji.get(link.kanji_id) ?? []
      orders.push(link.sort_order)
      perKanji.set(link.kanji_id, orders)
    }
    expect(perKanji.size).toBeGreaterThan(2000)
    for (const [kanji, orders] of perKanji) {
      expect(orders.length, kanji).toBeLessThanOrEqual(3)
      expect(new Set(orders).size, kanji).toBe(orders.length)
    }
  })

  it('examplesForKanji returns the ordered compound cards', () => {
    expect(examplesForKanji('水').map((word) => word.id)).toEqual(['水曜日', '水道', '海水浴'])
    expect(examplesForKanji('水')[0].meanings_es).toEqual(['miércoles'])
    expect(examplesForKanji('龍')).toEqual([])
  })
})

describe('tags (provenance, no invented FFVI data)', () => {
  it('ships tourism tags and zero final-fantasy-vi tags', () => {
    const tags = catalog.kanji_tags
    expect(tags.length).toBeGreaterThan(0)
    const tourism = tags.filter((row) => row.tag === 'tourism')
    const ffvi = tags.filter((row) => row.tag === 'final-fantasy-vi')
    expect(tourism).toHaveLength(81)
    expect(ffvi).toEqual([])
    expect(tourism.length).toBe(tags.length)
    for (const tag of tags) {
      expect(KANJI_IDS.has(tag.kanji_id), tag.kanji_id).toBe(true)
      expect(tag.provenance.trim()).not.toBe('')
      expect(Number.isInteger(tag.sort_order) && tag.sort_order > 0).toBe(true)
    }
    expect(new Set(tourism.map((row) => row.kanji_id)).size).toBe(81)
  })
})

describe('kana catalog', () => {
  it('contains 104 hiragana and 104 katakana as separate rows', () => {
    expect(catalog.kana).toHaveLength(208)
    expect(kanaForScript('hiragana', 'todos')).toHaveLength(104)
    expect(kanaForScript('katakana', 'todos')).toHaveLength(104)
    const ids = catalog.kana.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(208)
    for (const script of KANA_SCRIPTS) {
      for (const group of KANA_GROUPS) {
        expect(kanaForScript(script as 'hiragana', group as 'seion').length).toBeGreaterThan(0)
      }
    }
  })

  it('groups sum to 104 and sort orders are dense per script', () => {
    for (const script of ['hiragana', 'katakana'] as const) {
      const all = kanaForScript(script)
      const grouped = ['seion', 'dakuten', 'handakuten', 'yoon'].flatMap((group) =>
        kanaForScript(script, group as 'seion'),
      )
      expect(grouped).toHaveLength(104)
      expect(new Set(grouped.map((entry) => entry.id)).size).toBe(104)
      expect(all.map((entry) => entry.sort_order)).toEqual(
        Array.from({ length: 104 }, (_, index) => index + 1),
      )
      for (const entry of all) {
        expect(entry.script).toBe(script)
        expect(entry.id.startsWith(`${script}:`)).toBe(true)
        expect(entry.accepted_romaji.length).toBeGreaterThan(0)
        expect(entry.accepted_romaji).toContain(entry.romaji)
        expect(KANA_GROUPS.has(entry.kana_group)).toBe(true)
      }
    }
  })

  it('lookups by script/kana and by id agree', () => {
    expect(getKana('hiragana', 'あ')?.id).toBe('hiragana:あ')
    expect(getKana('katakana', 'ア')?.id).toBe('katakana:ア')
    expect(getKana('hiragana', 'ア')).toBeUndefined()
    expect(getKanaById('hiragana:あ')?.romaji).toBe('a')
    expect(getKanaById('katakana:ア')?.romaji).toBe('a')
    expect(getKanaById('kanji:水')).toBeUndefined()
  })

  it('catalog version is recorded', () => {
    expect(catalog.version).toMatch(/^catalog-\d{4}-\d{2}-\d{2}/)
  })
})
