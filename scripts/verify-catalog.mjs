/**
 * Validates the generated catalog (data/catalog) and its SQL migration.
 * Run with: npm run data:verify
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  kanaToRomaji,
  isRomajiAnswerCorrect,
  normalizeRomaji,
} from '../lib/romaji.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const errors = []
const checks = []

function check(condition, message) {
  if (!condition) errors.push(message)
}

function expect(condition, message) {
  check(condition, message)
  if (condition) checks.push(message)
}

function stripAffix(reading) {
  return String(reading).trim().replace(/^-+/, '').replace(/-+$/, '')
}

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog/catalog.json'), 'utf8'))
const metadata = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/catalog/metadata.json'), 'utf8'))
const migrationPath = path.join(ROOT, metadata.migration.file)
const migrationSql = fs.readFileSync(migrationPath, 'utf8')

// --- Kanji -----------------------------------------------------------------
const kanji = catalog.kanji
expect(Array.isArray(kanji), 'catalog.kanji is an array')
expect(kanji.length === 2136, 'catalog contains exactly 2,136 kanji')
const kanjiIds = new Set(kanji.map((k) => k.id))
expect(kanjiIds.size === 2136, 'the 2,136 kanji are unique')
expect(kanji.every((k) => [...k.id].length === 1), 'every kanji id is one character')
expect(kanji.every((k) => k.meanings_es.length > 0 && k.meanings_es.every((m) => m.trim())), 'every kanji has a Spanish meaning')
expect(kanji.every((k) => k.primary_romaji && k.accepted_romaji.includes(k.primary_romaji)), 'every kanji accepts its primary romaji')
expect(kanji.every((k) => k.onyomi.length + k.kunyomi.length > 0), 'every kanji has registered on/kun readings')
expect(kanji.every((k) => k.jlpt === null || /^N[1-5]$/.test(k.jlpt)), 'JLPT labels are N1-N5 or null')
expect(kanji.every((k) => Array.isArray(k.secondary_romaji)), 'every kanji has a secondary romaji list')

let readingFailures = 0
for (const k of kanji) {
  const readings = [...k.onyomi, ...k.kunyomi].map(stripAffix).filter(Boolean)
  for (const reading of readings) {
    const romaji = kanaToRomaji(reading, 'macron')
    if (!romaji || !isRomajiAnswerCorrect(romaji, k.accepted_romaji)) {
      readingFailures += 1
      if (readingFailures <= 5) errors.push(`reading ${reading} (${romaji}) of ${k.id} is not accepted`)
    }
  }
}
expect(readingFailures === 0, 'every registered on/kun reading is accepted for its kanji')
expect(kanji.some((k) => k.id === '剥'), 'canonical Jōyō form 剥 is present')
expect(kanji.some((k) => k.id === '叱'), 'canonical Jōyō form 叱 is present')
expect(!kanji.some((k) => k.id === '剝' || k.id === '𠮟'), 'old Kanji ES forms are not separate catalog entries')

// --- Vocabulary --------------------------------------------------------------
const vocab = catalog.vocabulary
const vocabById = new Map(vocab.map((v) => [v.id, v]))
expect(vocabById.size === vocab.length, 'vocabulary ids are unique')
expect(vocab.every((v) => [...v.id].length >= 2 && [...v.id].every((ch) => kanjiIds.has(ch))), 'vocabulary words are all-kanji compounds')
expect(vocab.every((v) => v.accepted_romaji.includes(v.primary_romaji)), 'every vocabulary word accepts its primary romaji')
expect(vocab.every((v) => v.accepted_romaji.every((a) => normalizeRomaji(a) === normalizeRomaji(v.primary_romaji))), 'vocabulary accepted spellings normalize to the primary romaji')
expect(new Set(vocab.map((v) => v.ent_seq)).size === vocab.length, 'vocabulary ent_seq values are unique')
expect(vocab.every((v) => v.meanings_es.length > 0), 'every vocabulary word has a Spanish meaning')
expect(vocab.every((v) => isRomajiAnswerCorrect(kanaToRomaji(v.reading_kana, 'macron'), v.accepted_romaji)), 'every vocabulary reading converts back to an accepted answer')

const links = catalog.kanji_vocabulary
const byKanji = new Map()
for (const link of links) {
  if (!byKanji.has(link.kanji_id)) byKanji.set(link.kanji_id, [])
  byKanji.get(link.kanji_id).push(link)
  expect(vocabById.has(link.vocabulary_id), `vocabulary ${link.vocabulary_id} exists for ${link.kanji_id}`)
  const word = link.vocabulary_id
  check(kanjiIds.has(link.kanji_id), `link kanji ${link.kanji_id} exists`)
  check([...word].includes(link.kanji_id), `example ${word} contains ${link.kanji_id}`)
}
expect(links.every((l) => l.sort_order >= 1 && l.sort_order <= 3), 'example positions are 1..3')
expect(new Set(links.map((l) => `${l.kanji_id}:${l.sort_order}`)).size === links.length, 'example positions are unique per kanji')
expect(new Set(links.map((l) => `${l.kanji_id}:${l.vocabulary_id}`)).size === links.length, 'example words are unique per kanji')
expect([...byKanji.values()].every((ls) => ls.length <= 3), 'no kanji has more than 3 examples')
expect([...vocabById.keys()].every((word) => links.some((l) => l.vocabulary_id === word)), 'every vocabulary row is used as an example')

const water = [...(byKanji.get('水') ?? [])].sort((a, b) => a.sort_order - b.sort_order).map((l) => l.vocabulary_id)
expect(water.includes('水曜日'), '水 includes 水曜日 as an example')
expect(water.includes('水道'), '水 includes 水道 as an example')

const wednesday = vocabById.get('水曜日')
expect(isRomajiAnswerCorrect('suiyōbi', wednesday.accepted_romaji), '水曜日 accepts suiyōbi')
expect(isRomajiAnswerCorrect('suiyoubi', wednesday.accepted_romaji), '水曜日 accepts suiyoubi (wāpuro)')
expect(isRomajiAnswerCorrect('suiyoobi', wednesday.accepted_romaji), '水曜日 accepts suiyoobi (doubled vowel)')
expect(isRomajiAnswerCorrect('Suiyoubi', wednesday.accepted_romaji), '水曜日 ignores case')
expect(isRomajiAnswerCorrect('  suiyoubi  ', wednesday.accepted_romaji), '水曜日 trims outer spaces')
expect(!isRomajiAnswerCorrect('suyōbi', wednesday.accepted_romaji), '水曜日 rejects suyōbi (dropped vowel)')
expect(!isRomajiAnswerCorrect('suyoubi', wednesday.accepted_romaji), '水曜日 rejects suyoubi (dropped vowel)')
const waterway = vocabById.get('水道')
expect(waterway.accepted_romaji.includes('suidou') && waterway.accepted_romaji.includes('suidoo') && waterway.accepted_romaji.includes('suidō'), '水道 stores macron, wāpuro and doubled-vowel spellings')
expect(!isRomajiAnswerCorrect('sudo', waterway.accepted_romaji), '水道 rejects sudo')
expect(wednesday.tags.includes('core') && wednesday.tags.includes('ichi1'), '水曜日 carries its JMdict priority and core tags')

// --- Tags --------------------------------------------------------------------
const tags = catalog.kanji_tags
expect(tags.length > 0 && tags.every((t) => t.tag === 'tourism'), 'generated catalog only contains editorial tourism tags')
expect(!tags.some((t) => t.tag === 'final-fantasy-vi'), 'no Final Fantasy VI tag is claimed without a verified source')
expect(tags.every((t) => kanjiIds.has(t.kanji_id) && t.provenance.trim() && t.sort_order > 0), 'every tag has a valid kanji, provenance and positive order')
expect(new Set(tags.map((t) => `${t.kanji_id}:${t.tag}`)).size === tags.length, 'kanji tags are unique')
expect(new Set(tags.map((t) => `${t.kanji_id}:${t.sort_order}`)).size === tags.length, 'tag order is unique per kanji')
expect(catalog.kanji.some((k) => k.id === '旅') && tags.some((t) => t.kanji_id === '旅'), 'tourism tag example: 旅')

// --- Kana --------------------------------------------------------------------
const kana = catalog.kana
expect(kana.length === 208, 'kana catalog contains 208 rows')
expect(kana.filter((k) => k.script === 'hiragana').length === 104, '104 hiragana rows')
expect(kana.filter((k) => k.script === 'katakana').length === 104, '104 katakana rows')
expect(new Set(kana.map((k) => k.id)).size === 208, 'kana ids are unique')
expect(kana.every((k) => k.accepted_romaji.includes(k.romaji) && isRomajiAnswerCorrect(k.romaji, k.accepted_romaji)), 'every kana accepts its romaji')
expect(new Set(kana.map((k) => `${k.script}:${k.sort_order}`)).size === 208, 'kana order is unique per script')
expect(new Set(kana.map((k) => `${k.script}:${k.kana}`)).size === 208, 'kana glyphs are unique per script')

// --- Metadata and migration ---------------------------------------------------
expect(metadata.counts.kanji === 2136, 'metadata records 2,136 kanji')
expect(metadata.counts.vocabulary === vocab.length, 'metadata vocabulary count matches')
expect(metadata.counts.kana === 208, 'metadata kana count matches')
expect(metadata.counts.kanji_tags_final_fantasy_vi === 0, 'metadata records zero Final Fantasy VI tags')
expect(metadata.sources.length >= 6, 'metadata lists data sources and licenses')

const sha = crypto.createHash('sha256').update(migrationSql, 'utf8').digest('hex')
expect(sha === metadata.migration.sha256, 'catalog migration matches the sha256 recorded in metadata')
expect(migrationSql.includes('insert into public.kanji ('), 'migration inserts kanji')
expect(migrationSql.includes('insert into public.vocabulary ('), 'migration inserts vocabulary')
expect(migrationSql.includes('insert into public.kanji_vocabulary ('), 'migration inserts kanji_vocabulary')
expect(migrationSql.includes('insert into public.kanji_tags ('), 'migration inserts kanji_tags')
expect(migrationSql.includes('insert into public.kana ('), 'migration inserts kana')
expect(migrationSql.includes('水曜日') && migrationSql.includes('水'), 'migration contains real catalog data')
expect(!migrationSql.includes('final-fantasy-vi'), 'catalog migration does not claim Final Fantasy VI rows')
expect(!/20\d\d-\d\d-\d\dT\d\d:/.test(migrationSql), 'migration is deterministic (no generation timestamp)')

if (errors.length) {
  console.error(`Catalog verification FAILED (${errors.length} problem${errors.length === 1 ? '' : 's'}):`)
  for (const error of errors.slice(0, 40)) console.error('  -', error)
  process.exit(1)
}

console.log(`Catalog OK: ${checks.length} checks passed`)
console.log(`  kanji: 2136 unique | vocabulary: ${vocab.length} | examples: ${links.length} | tourism tags: ${tags.length} | kana: ${kana.length}`)
console.log(`  coverage: ${metadata.coverage.examples_per_kanji[3]} kanji with 3 examples, ${metadata.coverage.kanji_without_examples} without an available example`)
console.log(`  migration sha256: ${sha}`)
