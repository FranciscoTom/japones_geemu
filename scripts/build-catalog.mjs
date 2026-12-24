/**
 * Builds the deterministic Jōyō catalog and its SQL migration from the raw
 * sources kept in data/raw/ (not committed):
 *
 *   kanjidic2.xml.gz   readings, radical, strokes, KANJIDIC2 frequency
 *   kanji-jouyou.json  canonical 2,136 Jōyō list + grade
 *   kanji-es.json      Spanish meanings + orientative JLPT level
 *   radicales.yaml     Spanish names for the 214 classical radicals
 *   freq-*.csv         Aozora / news / Wikipedia frequency ranks
 *   JMdict.gz          all-kanji compounds with Spanish glosses and readings
 *
 * Outputs:
 *   data/catalog/catalog.json
 *   data/catalog/metadata.json
 *   migrations/20261224000002_catalog.sql
 *
 * Run with: npm run data:build
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  kanaToRomaji,
  romajiVariants,
  normalizeRomaji,
} from '../lib/romaji.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RAW = path.join(ROOT, 'data', 'raw')
const OUT = path.join(ROOT, 'data', 'catalog')
const MIGRATION_FILE = '20261224000002_catalog.sql'
const MIGRATION_PATH = path.join(ROOT, 'migrations', MIGRATION_FILE)
const CATALOG_VERSION = 'catalog-2026-12-24.1'

const ESR_ALIAS = new Map([
  ['剝', '剥'],
  ['𠮟', '叱'],
])
const FORCED_EXAMPLES = { 水: ['水曜日', '水道'] }

// Curation is editorial: these words get a theme tag and are preferred as the
// examples shown on a kanji card. Only words present in JMdict with Spanish
// glosses can be curated; the build fails loudly if one is missing.
const CURATED = [
  // core
  ['水曜日', 'core'], ['水道', 'core'], ['月曜日', 'core'], ['火曜日', 'core'],
  ['木曜日', 'core'], ['金曜日', 'core'], ['土曜日', 'core'], ['日曜日', 'core'],
  ['日本', 'core'], ['日本語', 'core'], ['日本人', 'core'], ['学校', 'core'],
  ['先生', 'core'], ['学生', 'core'], ['友人', 'core'], ['家族', 'core'],
  ['毎日', 'core'], ['今日', 'core'], ['明日', 'core'], ['昨日', 'core'],
  ['時間', 'core'], ['会社', 'core'], ['仕事', 'core'], ['天気', 'core'],
  ['元気', 'core'], ['大丈夫', 'core'], ['一番', 'core'], ['勉強', 'core'],
  ['毎週', 'core'], ['毎月', 'core'], ['毎年', 'core'], ['今年', 'core'],
  ['来年', 'core'], ['去年', 'core'], ['午前', 'core'], ['午後', 'core'],
  ['全部', 'core'], ['大人', 'core'], ['牛肉', 'core'], ['手紙', 'core'],
  ['電話', 'core'], ['新聞', 'core'], ['雑誌', 'core'], ['音楽', 'core'],
  ['映画', 'core'],
  // tourism (editorial selection of travel-related vocabulary)
  ['旅館', 'tourism'], ['旅行', 'tourism'], ['温泉', 'tourism'], ['観光', 'tourism'],
  ['空港', 'tourism'], ['切符', 'tourism'], ['荷物', 'tourism'], ['案内', 'tourism'],
  ['地図', 'tourism'], ['部屋', 'tourism'], ['予約', 'tourism'], ['料理', 'tourism'],
  ['注文', 'tourism'], ['会計', 'tourism'], ['景色', 'tourism'], ['神社', 'tourism'],
  ['寺院', 'tourism'], ['博物館', 'tourism'], ['美術館', 'tourism'], ['公園', 'tourism'],
  ['市場', 'tourism'], ['土産', 'tourism'], ['名物', 'tourism'], ['交通', 'tourism'],
  ['道路', 'tourism'], ['宿屋', 'tourism'], ['食堂', 'tourism'], ['喫茶店', 'tourism'],
  ['店員', 'tourism'], ['両替', 'tourism'], ['時刻表', 'tourism'], ['入国', 'tourism'],
  ['出国', 'tourism'], ['税関', 'tourism'], ['外国', 'tourism'], ['外国人', 'tourism'],
  ['電車', 'tourism'], ['列車', 'tourism'], ['乗車', 'tourism'], ['下車', 'tourism'],
  ['改札', 'tourism'], ['海水浴', 'tourism'], ['遊園地', 'tourism'], ['動物園', 'tourism'],
  ['水族館', 'tourism'], ['海岸', 'tourism'], ['名所', 'tourism'],
]

function fail(message) {
  throw new Error(message)
}

function decodeXml(text) {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')
}

function cleanText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

function stripAffix(reading) {
  return cleanText(reading).replace(/^-+/, '').replace(/-+$/, '').trim()
}

function isAffix(reading) {
  const r = cleanText(reading)
  return r.startsWith('-') || r.endsWith('-')
}

function uniqueStrings(values) {
  const seen = new Set()
  const out = []
  for (const raw of values) {
    const v = cleanText(raw)
    if (v && !seen.has(v)) {
      seen.add(v)
      out.push(v)
    }
  }
  return out
}

/**
 * Stored accepted spellings: every distinct display variant (macron, wāpuro,
 * doubled vowel). Validation normalizes them, so `suiyoubi`, `suiyoobi` and
 * `suiyōbi` are all accepted for 水曜日; all three are also stored verbatim.
 */
function acceptedVariants(values) {
  const seen = new Set()
  const out = []
  for (const raw of values) {
    const v = cleanText(raw).toLowerCase()
    if (v && !seen.has(v)) {
      seen.add(v)
      out.push(v)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

function parseKanjidic2() {
  const xml = zlib.gunzipSync(fs.readFileSync(path.join(RAW, 'kanjidic2.xml.gz'))).toString('utf8')
  const map = new Map()
  const blockRe = /<character>([\s\S]*?)<\/character>/g
  let m
  while ((m = blockRe.exec(xml)) !== null) {
    const block = m[1]
    const literal = block.match(/<literal>(.*?)<\/literal>/)?.[1]
    if (!literal) continue
    const on = [...block.matchAll(/<reading r_type="ja_on">(.*?)<\/reading>/g)].map((x) => cleanText(x[1]))
    const kun = [...block.matchAll(/<reading r_type="ja_kun">(.*?)<\/reading>/g)].map((x) => cleanText(x[1]))
    const grade = Number(block.match(/<grade>(\d+)<\/grade>/)?.[1] ?? 0)
    const freq = Number(block.match(/<freq>(\d+)<\/freq>/)?.[1] ?? 0) || null
    const radical = Number(block.match(/<rad_value rad_type="classical">(\d+)<\/rad_value>/)?.[1] ?? 0) || null
    const strokes = Number(block.match(/<stroke_count>(\d+)<\/stroke_count>/)?.[1] ?? 0) || null
    map.set(literal, { on, kun, grade, freq, radical, strokes })
  }
  return map
}

function parseRadicals() {
  const map = new Map()
  for (const line of fs.readFileSync(path.join(RAW, 'radicales.yaml'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^(\d+):\s*\{forma:\s*([^,]+),\s*nombre:\s*([^,}]+)/)
    if (m) map.set(Number(m[1]), { forma: cleanText(m[2]), nombre: cleanText(m[3]) })
  }
  return map
}

function parseFrequency(corpus) {
  const map = new Map()
  const lines = fs.readFileSync(path.join(RAW, `freq-${corpus}.csv`), 'utf8').split(/\r?\n/)
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue
    const cols = line.split(',')
    const rank = Number(cols[0])
    const ch = cols[2]
    if (rank > 0 && ch) map.set(ch, rank)
  }
  return map
}

function parseKanjiEs() {
  const data = JSON.parse(fs.readFileSync(path.join(RAW, 'kanji-es.json'), 'utf8'))
  const map = new Map()
  for (const entry of data.elementos) {
    if (!entry.Kanji) continue
    const canonical = ESR_ALIAS.get(entry.Kanji) ?? entry.Kanji
    map.set(canonical, entry)
  }
  return { version: data.version ?? null, kanjidic2: data.kanjidic2 ?? null, map }
}

// ---------------------------------------------------------------------------
// Kanji
// ---------------------------------------------------------------------------

function buildKanji() {
  const joyo = JSON.parse(fs.readFileSync(path.join(RAW, 'kanji-jouyou.json'), 'utf8'))
  const kanjidic = parseKanjidic2()
  const radicals = parseRadicals()
  const kanjiEs = parseKanjiEs()
  const freqs = {
    aozora: parseFrequency('aozora'),
    news: parseFrequency('news'),
    wikipedia: parseFrequency('wikipedia'),
  }

  const joyoKeys = Object.keys(joyo).sort((a, b) => a.codePointAt(0) - b.codePointAt(0))
  if (joyoKeys.length !== 2136) fail(`Expected 2,136 Jōyō kanji, got ${joyoKeys.length}`)
  if (new Set(joyoKeys).size !== 2136) fail('Duplicate Jōyō kanji in kanji-jouyou.json')
  if (radicals.size !== 214) fail(`Expected 214 classical radicals, got ${radicals.size}`)

  const out = []
  for (const ch of joyoKeys) {
    const joyoEntry = joyo[ch]
    const kd = kanjidic.get(ch)
    if (!kd) fail(`KANJIDIC2 entry missing for Jōyō kanji ${ch}`)
    if (!kd.on.length && !kd.kun.length) fail(`No readings for ${ch}`)
    if (!kd.radical || !radicals.has(kd.radical)) fail(`Classical radical missing for ${ch}`)
    const es = kanjiEs.map.get(ch)
    if (!es) fail(`Kanji ES entry missing for ${ch}`)

    const mainMeaning = cleanText(es['Significado principal'])
    if (!mainMeaning) fail(`Spanish main meaning missing for ${ch}`)
    const secondaryMeanings = String(es['Significados secundarios'] ?? '')
      .split(/[,;、]/)
      .map(cleanText)
      .filter(Boolean)
    const meanings = uniqueStrings([mainMeaning, ...secondaryMeanings])

    const jlptRaw = cleanText(es['JLPT orientativo']).toUpperCase()
    const jlpt = /^N[1-5]$/.test(jlptRaw) ? jlptRaw : null

    // Primary reading: first kun'yomi without an affix marker, else first
    // on'yomi, else the first kun'yomi. Affix markers (-) are not pronounced.
    const primaryRaw =
      kd.kun.find((r) => !isAffix(r)) ??
      kd.on.find((r) => !isAffix(r)) ??
      kd.kun[0] ??
      kd.on[0]
    const primaryReading = stripAffix(primaryRaw)
    const primaryRomaji = kanaToRomaji(primaryReading, 'macron')
    if (!primaryRomaji) fail(`Could not convert primary reading for ${ch}`)

    const primaryNorm = normalizeRomaji(primaryRomaji)
    const seenSecondary = new Set([primaryNorm])
    const secondaryRomaji = []
    for (const raw of [...kd.on, ...kd.kun]) {
      const reading = stripAffix(raw)
      if (!reading) continue
      const romaji = kanaToRomaji(reading, 'macron')
      const norm = normalizeRomaji(romaji)
      if (!norm || seenSecondary.has(norm)) continue
      seenSecondary.add(norm)
      secondaryRomaji.push(romaji)
    }

    const variants = [primaryRomaji]
    for (const raw of [...kd.on, ...kd.kun]) {
      const reading = stripAffix(raw)
      if (!reading) continue
      for (const v of romajiVariants(reading)) variants.push(v)
    }
    const acceptedRomaji = acceptedVariants(variants)
    if (!acceptedRomaji.length) fail(`No accepted romaji for ${ch}`)

    const grade = Number(joyoEntry.grade)
    if (![1, 2, 3, 4, 5, 6, 8].includes(grade)) fail(`Unexpected grade for ${ch}: ${joyoEntry.grade}`)

    out.push({
      id: ch,
      grade,
      stroke_count: kd.strokes ?? joyoEntry.strokes,
      radical_number: kd.radical,
      radical_form: radicals.get(kd.radical).forma,
      radical_name_es: radicals.get(kd.radical).nombre,
      onyomi: uniqueStrings(kd.on),
      kunyomi: uniqueStrings(kd.kun),
      primary_reading: primaryReading,
      primary_romaji: primaryRomaji,
      secondary_romaji: secondaryRomaji,
      accepted_romaji: acceptedRomaji,
      meanings_es: meanings,
      jlpt,
      freq_kanjidic: kd.freq,
      freq_aozora: freqs.aozora.get(ch) ?? null,
      freq_news: freqs.news.get(ch) ?? null,
      freq_wikipedia: freqs.wikipedia.get(ch) ?? null,
    })
  }
  return { kanji: out, kanjiEs }
}

// ---------------------------------------------------------------------------
// Kana
// ---------------------------------------------------------------------------

const KANA_ROWS = [
  ['seion', ['あ', 'い', 'う', 'え', 'お', 'か', 'き', 'く', 'け', 'こ', 'さ', 'し', 'す', 'せ', 'そ', 'た', 'ち', 'つ', 'て', 'と', 'な', 'に', 'ぬ', 'ね', 'の', 'は', 'ひ', 'ふ', 'へ', 'ほ', 'ま', 'み', 'む', 'め', 'も', 'や', 'ゆ', 'よ', 'ら', 'り', 'る', 'れ', 'ろ', 'わ', 'を', 'ん']],
  ['dakuten', ['が', 'ぎ', 'ぐ', 'げ', 'ご', 'ざ', 'じ', 'ず', 'ぜ', 'ぞ', 'だ', 'ぢ', 'づ', 'で', 'ど', 'ば', 'び', 'ぶ', 'べ', 'ぼ']],
  ['handakuten', ['ぱ', 'ぴ', 'ぷ', 'ぺ', 'ぽ']],
  ['yoon', ['きゃ', 'きゅ', 'きょ', 'しゃ', 'しゅ', 'しょ', 'ちゃ', 'ちゅ', 'ちょ', 'にゃ', 'にゅ', 'にょ', 'ひゃ', 'ひゅ', 'ひょ', 'みゃ', 'みゅ', 'みょ', 'りゃ', 'りゅ', 'りょ', 'ぎゃ', 'ぎゅ', 'ぎょ', 'じゃ', 'じゅ', 'じょ', 'びゃ', 'びゅ', 'びょ', 'ぴゃ', 'ぴゅ', 'ぴょ']],
]

function hiraganaToKatakana(value) {
  let out = ''
  for (const ch of value) {
    const code = ch.codePointAt(0)
    out += code >= 0x3041 && code <= 0x3096 ? String.fromCodePoint(code + 0x60) : ch
  }
  return out
}

function buildKana() {
  const out = []
  for (const [script, offset] of [['hiragana', 0], ['katakana', 0x60]]) {
    let order = 0
    for (const [group, rows] of KANA_ROWS) {
      for (const kana of rows) {
        const display = offset === 0 ? kana : hiraganaToKatakana(kana)
        const romaji = kanaToRomaji(kana, 'macron')
        if (!romaji) fail(`No romaji for kana ${kana}`)
        order += 1
        out.push({
          id: `${script}:${display}`,
          script,
          kana: display,
          romaji,
          accepted_romaji: acceptedVariants(romajiVariants(kana)),
          kana_group: group,
          sort_order: order,
        })
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Vocabulary from JMdict
// ---------------------------------------------------------------------------

const PRIORITY_ORDER = ['ichi1', 'ichi2', 'news1', 'news2', 'spec1', 'spec2', 'gai1', 'gai2']
const PRIORITY_SCORE = {
  ichi1: 60, ichi2: 45, news1: 35, news2: 25,
  spec1: 30, spec2: 20, gai1: 25, gai2: 15,
}

function isPriorityTag(tag) {
  return PRIORITY_ORDER.includes(tag) || /^nf\d+$/.test(tag)
}

function priorityTagScore(tag) {
  if (PRIORITY_SCORE[tag] != null) return PRIORITY_SCORE[tag]
  const m = /^nf(\d+)$/.exec(tag)
  if (m) return Math.max(2, 40 - Number(m[1]))
  return 0
}

function sortPriorityTags(tags) {
  return [...new Set(tags)].sort((a, b) => {
    const ai = PRIORITY_ORDER.indexOf(a)
    const bi = PRIORITY_ORDER.indexOf(b)
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1
      if (bi === -1) return -1
      return ai - bi
    }
    const an = /^nf(\d+)$/.exec(a)
    const bn = /^nf(\d+)$/.exec(b)
    if (an && bn) return Number(an[1]) - Number(bn[1])
    return a.localeCompare(b)
  })
}

function isKanaOnly(value) {
  return /^[ぁ-ゖァ-ヶー]+$/u.test(value)
}

function parseSpanishGlosses(block) {
  const glosses = []
  for (const m of block.matchAll(/<gloss\b([^>]*)>([\s\S]*?)<\/gloss>/g)) {
    if (!/xml:lang="spa"/.test(m[1])) continue
    const text = cleanText(decodeXml(m[2]))
    if (text) glosses.push(text)
  }
  return [...new Set(glosses)]
}

function buildVocabulary(kanjiList) {
  const kanjiSet = new Set(kanjiList.map((k) => k.id))
  const xml = zlib.gunzipSync(fs.readFileSync(path.join(RAW, 'JMdict.gz'))).toString('utf8')
  const curatedIndex = new Map(CURATED.map(([word, theme], i) => [word, { theme, index: i }]))
  if (curatedIndex.size !== CURATED.length) fail('Duplicate word in CURATED')

  /** @type {Map<string, any>} */
  const bestByWord = new Map()
  let entriesWithSpanish = 0
  let position = 0

  while (true) {
    const start = xml.indexOf('<entry>', position)
    if (start === -1) break
    const end = xml.indexOf('</entry>', start)
    if (end === -1) break
    const block = xml.slice(start + 7, end)
    position = end + 8

    if (!block.includes('xml:lang="spa"')) continue
    const glosses = parseSpanishGlosses(block)
    if (!glosses.length) continue
    entriesWithSpanish += 1

    const entSeq = Number(/<ent_seq>(\d+)<\/ent_seq>/.exec(block)?.[1] ?? 0)
    if (!entSeq) continue

    const keles = [...block.matchAll(/<k_ele>([\s\S]*?)<\/k_ele>/g)].map((m) => ({
      keb: cleanText(decodeXml(/<keb>(.*?)<\/keb>/.exec(m[1])?.[1] ?? '')),
      pri: [...m[1].matchAll(/<ke_pri>(.*?)<\/ke_pri>/g)].map((x) => cleanText(x[1])),
      inf: [...m[1].matchAll(/<ke_inf>(.*?)<\/ke_inf>/g)].map((x) => cleanText(x[1])),
    }))
    const reles = [...block.matchAll(/<r_ele>([\s\S]*?)<\/r_ele>/g)].map((m) => ({
      reb: cleanText(decodeXml(/<reb>(.*?)<\/reb>/.exec(m[1])?.[1] ?? '')),
      restr: [...m[1].matchAll(/<re_restr>(.*?)<\/re_restr>/g)].map((x) => cleanText(decodeXml(x[1]))),
      pri: [...m[1].matchAll(/<re_pri>(.*?)<\/re_pri>/g)].map((x) => cleanText(x[1])),
      nokanji: /<re_nokanji\s*\/>/.test(m[1]),
    }))

    // One word per JMdict entry: several kanji forms of one entry are spelling
    // variants (e.g. 一応 / 一往). Keep a curated form if present, else the
    // form with the strongest priority tags and the earliest position.
    const entryCandidates = []
    for (const [keleIndex, kele] of keles.entries()) {
      const word = kele.keb
      if (word.length < 2 || word.length > 8) continue
      if (![...word].every((ch) => kanjiSet.has(ch))) continue
      if (kele.inf.some((inf) => /(?:&|^)(?:sK|iK|oK|rK)(?:;|$)/.test(inf))) continue

      const applicable = reles.filter(
        (r) => isKanaOnly(r.reb) && !r.nokanji && (r.restr.length === 0 || r.restr.includes(word)),
      )
      if (!applicable.length) continue

      let reading = null
      let readingScore = -1
      for (const r of applicable) {
        const score = r.pri.filter(isPriorityTag).reduce((sum, t) => sum + priorityTagScore(t), 0)
        if (score > readingScore) {
          reading = r
          readingScore = score
        }
      }
      if (!reading) continue

      const primaryRomaji = kanaToRomaji(reading.reb, 'macron')
      const accepted = acceptedVariants(romajiVariants(reading.reb))
      if (!primaryRomaji || !accepted.length) continue

      const priorityTags = sortPriorityTags(
        [...kele.pri, ...reading.pri].filter(isPriorityTag),
      )
      const common = priorityTags.length > 0
      const commonScore = priorityTags.reduce((sum, t) => sum + priorityTagScore(t), 0)
      const priorityScore = (common ? 1000 : 0) + commonScore
      const meanings = glosses.slice(0, 4)

      entryCandidates.push({
        id: word,
        ent_seq: entSeq,
        reading_kana: reading.reb,
        primary_romaji: primaryRomaji,
        accepted_romaji: accepted,
        meanings_es: meanings,
        priority_tags: priorityTags,
        common,
        priority_score: priorityScore,
        curated: curatedIndex.get(word)?.theme ?? null,
        curated_index: curatedIndex.get(word)?.index ?? null,
        kele_index: keleIndex,
      })
    }

    if (!entryCandidates.length) continue
    const entryBest =
      entryCandidates.find((c) => c.curated !== null) ??
      entryCandidates.reduce((best, c) =>
        c.priority_score > best.priority_score ||
        (c.priority_score === best.priority_score && c.kele_index < best.kele_index)
          ? c
          : best,
      )
    const prev = bestByWord.get(entryBest.id)
    if (
      !prev ||
      entryBest.priority_score > prev.priority_score ||
      (entryBest.priority_score === prev.priority_score && entryBest.ent_seq < prev.ent_seq)
    ) {
      bestByWord.set(entryBest.id, entryBest)
    }
  }

  if (entriesWithSpanish === 0) fail('No JMdict entries with Spanish glosses parsed')

  for (const [word, info] of curatedIndex) {
    const candidate = bestByWord.get(word)
    if (!candidate) fail(`Curated vocabulary word missing from JMdict/Spanish data: ${word} (${info.theme})`)
  }

  const byKanji = new Map()
  for (const candidate of bestByWord.values()) {
    for (const ch of new Set([...candidate.id])) {
      if (!byKanji.has(ch)) byKanji.set(ch, [])
      byKanji.get(ch).push(candidate)
    }
  }

  const reuse = new Map()
  const selected = new Set()
  const links = []

  const rankFill = (c) => {
    const lengthPenalty = 8 * (c.id.length - 2)
    const reusePenalty = 12 * (reuse.get(c.id) ?? 0)
    return c.priority_score - lengthPenalty - reusePenalty
  }

  for (const kanji of kanjiList) {
    const ch = kanji.id
    const pool = byKanji.get(ch) ?? []
    const picked = []
    const add = (c) => {
      if (c && !picked.includes(c)) picked.push(c)
    }

    // 1. Forced words (水曜日 and 水道 for 水).
    for (const word of FORCED_EXAMPLES[ch] ?? []) {
      const c = bestByWord.get(word)
      if (!c || ![...word].includes(ch)) fail(`Forced example ${word} not available for ${ch}`)
      add(c)
    }

    // 2. Curated words, up to 2 (or 3 when words were forced).
    const curatedLimit = (FORCED_EXAMPLES[ch] ?? []).length ? 3 : 2
    const curatedCandidates = pool
      .filter((c) => c.curated)
      .sort((a, b) => a.curated_index - b.curated_index)
    for (const c of curatedCandidates) {
      if (picked.length >= curatedLimit) break
      add(c)
    }

    // 3. Fill with the best remaining words, preferring common ones and
    //    spreading reused words across kanji.
    while (picked.length < 3) {
      let best = null
      let bestRank = -Infinity
      for (const c of pool) {
        if (picked.includes(c)) continue
        const rank = rankFill(c)
        if (
          rank > bestRank ||
          (rank === bestRank && best && c.ent_seq < best.ent_seq)
        ) {
          best = c
          bestRank = rank
        }
      }
      if (!best) break
      add(best)
    }

    picked.forEach((c, i) => {
      selected.add(c.id)
      reuse.set(c.id, (reuse.get(c.id) ?? 0) + 1)
      links.push({ kanji_id: ch, vocabulary_id: c.id, sort_order: i + 1 })
    })
  }

  const vocabulary = [...selected]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((word) => {
      const c = bestByWord.get(word)
      const tags = [...c.priority_tags]
      if (c.curated) tags.push(c.curated)
      return {
        id: c.id,
        ent_seq: c.ent_seq,
        reading_kana: c.reading_kana,
        primary_romaji: c.primary_romaji,
        accepted_romaji: c.accepted_romaji,
        meanings_es: c.meanings_es,
        tags,
      }
    })

  // Editorial tourism tag: every kanji appearing in a curated tourism word.
  const kanjiTags = []
  for (const [word, theme] of CURATED) {
    if (theme !== 'tourism') continue
    for (const ch of new Set([...word])) {
      if (!kanjiSet.has(ch)) continue
      if (kanjiTags.some((t) => t.kanji_id === ch && t.tag === 'tourism')) continue
      const order = kanjiTags.filter((t) => t.kanji_id === ch).length + 1
      kanjiTags.push({
        kanji_id: ch,
        tag: 'tourism',
        provenance: 'editorial:tourism-vocabulary-v1',
        sort_order: order,
      })
    }
  }
  kanjiTags.sort((a, b) =>
    a.kanji_id.codePointAt(0) - b.kanji_id.codePointAt(0) || a.sort_order - b.sort_order,
  )

  return {
    vocabulary,
    links,
    kanjiTags,
    stats: {
      entriesWithSpanish,
      dedupedCandidates: bestByWord.size,
      selectedVocabulary: vocabulary.length,
    },
  }
}

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------

function sqlText(value) {
  if (value === null || value === undefined) return 'null'
  return `'${String(value).replace(/'/g, "''")}'`
}

function sqlTextArray(values) {
  if (!values || values.length === 0) return `'{}'::text[]`
  return `array[${values.map(sqlText).join(', ')}]::text[]`
}

function sqlNumber(value) {
  if (value === null || value === undefined) return 'null'
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`Bad numeric value: ${value}`)
  return String(value)
}

function insertChunks(table, columns, rows, chunkSize = 100) {
  const chunks = []
  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = rows.slice(i, i + chunkSize)
    chunks.push(
      `insert into public.${table} (${columns.join(', ')}) values\n` +
        slice.map((row) => `  (${row.join(', ')})`).join(',\n') +
        ';',
    )
  }
  return chunks.join('\n\n')
}

function buildCatalogSql(catalog) {
  const parts = [
    '-- Generated by scripts/build-catalog.mjs from the raw sources in data/raw/.',
    `-- Catalog version: ${catalog.version}`,
    '-- Do not edit by hand: change the build script and run `npm run data:build`.',
    '',
  ]

  parts.push(
    insertChunks(
      'kanji',
      ['id', 'grade', 'stroke_count', 'radical_number', 'radical_form', 'radical_name_es', 'onyomi', 'kunyomi', 'primary_reading', 'primary_romaji', 'secondary_romaji', 'accepted_romaji', 'meanings_es', 'jlpt', 'freq_kanjidic', 'freq_aozora', 'freq_news', 'freq_wikipedia'],
      catalog.kanji.map((k) => [
        sqlText(k.id), sqlNumber(k.grade), sqlNumber(k.stroke_count), sqlNumber(k.radical_number),
        sqlText(k.radical_form), sqlText(k.radical_name_es), sqlTextArray(k.onyomi), sqlTextArray(k.kunyomi),
        sqlText(k.primary_reading), sqlText(k.primary_romaji), sqlTextArray(k.secondary_romaji),
        sqlTextArray(k.accepted_romaji), sqlTextArray(k.meanings_es), sqlText(k.jlpt),
        sqlNumber(k.freq_kanjidic), sqlNumber(k.freq_aozora), sqlNumber(k.freq_news), sqlNumber(k.freq_wikipedia),
      ]),
      80,
    ),
  )
  parts.push('')
  parts.push(
    insertChunks(
      'vocabulary',
      ['id', 'ent_seq', 'reading_kana', 'primary_romaji', 'accepted_romaji', 'meanings_es', 'tags'],
      catalog.vocabulary.map((v) => [
        sqlText(v.id), sqlNumber(v.ent_seq), sqlText(v.reading_kana), sqlText(v.primary_romaji),
        sqlTextArray(v.accepted_romaji), sqlTextArray(v.meanings_es), sqlTextArray(v.tags),
      ]),
      100,
    ),
  )
  parts.push('')
  parts.push(
    insertChunks(
      'kanji_vocabulary',
      ['kanji_id', 'vocabulary_id', 'sort_order'],
      catalog.kanji_vocabulary.map((r) => [sqlText(r.kanji_id), sqlText(r.vocabulary_id), sqlNumber(r.sort_order)]),
      150,
    ),
  )
  parts.push('')
  parts.push(
    insertChunks(
      'kanji_tags',
      ['kanji_id', 'tag', 'provenance', 'sort_order'],
      catalog.kanji_tags.map((t) => [sqlText(t.kanji_id), sqlText(t.tag), sqlText(t.provenance), sqlNumber(t.sort_order)]),
      150,
    ),
  )
  parts.push('')
  parts.push(
    insertChunks(
      'kana',
      ['id', 'script', 'kana', 'romaji', 'accepted_romaji', 'kana_group', 'sort_order'],
      catalog.kana.map((k) => [
        sqlText(k.id), sqlText(k.script), sqlText(k.kana), sqlText(k.romaji),
        sqlTextArray(k.accepted_romaji), sqlText(k.kana_group), sqlNumber(k.sort_order),
      ]),
      104,
    ),
  )
  parts.push('')
  return parts.join('\n')
}

// ---------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------

function buildMetadata(catalog, buildStats, migrationSql, examplesPerKanji, missingExamples) {
  const countKana = (script) => catalog.kana.filter((k) => k.script === script).length
  return {
    version: catalog.version,
    builtBy: 'scripts/build-catalog.mjs',
    deterministic: true,
    counts: {
      kanji: catalog.kanji.length,
      vocabulary: catalog.vocabulary.length,
      kanji_vocabulary: catalog.kanji_vocabulary.length,
      kanji_tags_tourism: catalog.kanji_tags.filter((t) => t.tag === 'tourism').length,
      kanji_tags_final_fantasy_vi: catalog.kanji_tags.filter((t) => t.tag === 'final-fantasy-vi').length,
      kana: catalog.kana.length,
      kana_hiragana: countKana('hiragana'),
      kana_katakana: countKana('katakana'),
    },
    coverage: {
      examples_per_kanji: examplesPerKanji,
      kanji_with_at_least_one_example: catalog.kanji.length - missingExamples.length,
      kanji_without_examples: missingExamples.length,
      missing_example_kanji: missingExamples,
      kanji_with_tourism_tag: new Set(catalog.kanji_tags.filter((t) => t.tag === 'tourism').map((t) => t.kanji_id)).size,
      kanji_with_jlpt: catalog.kanji.filter((k) => k.jlpt !== null).length,
      kanji_with_kanjidic_frequency: catalog.kanji.filter((k) => k.freq_kanjidic !== null).length,
      vocabulary_from_jmdict_entries_with_spanish_glosses: buildStats.entriesWithSpanish,
      vocabulary_candidates_deduped: buildStats.dedupedCandidates,
    },
    sources: [
      {
        id: 'kanjidic2',
        name: 'KANJIDIC2 (EDRDG)',
        url: 'https://www.edrdg.org/wiki/index.php/KANJIDIC_Project',
        license: 'CC BY-SA 4.0',
        usage: 'On/kun readings, grade, stroke count, classical radical number, KANJIDIC2 frequency rank.',
      },
      {
        id: 'kanji-jouyou',
        name: 'Kanji Data — kanji-jouyou.json (David Gouveia / davidluzgouveia)',
        url: 'https://github.com/davidluzgouveia/kanji-data',
        license: 'MIT',
        usage: 'Canonical list of the 2,136 Jōyō kanji and school grade; used as the catalog membership list and for canonical forms 剥 and 叱.',
      },
      {
        id: 'kanji-es',
        name: 'Kanji ES (kanji-es.json v1.2.2)',
        url: null,
        license: 'CC BY-SA 4.0 · Kanji ES',
        usage: 'Spanish meanings and orientative JLPT level. The file is a project-supplied source; no verified public URL was available. Its own credits list KANJIDIC2, KanjiVG, JMdict, JmdictFurigana, scriptin/kanji-frequency and Jonathan Waller JLPT lists. Meanings are AI-generated from open sources with sampled human review, not a human-verified dictionary.',
      },
      {
        id: 'radicales',
        name: 'radicales.yaml (project-supplied)',
        url: null,
        license: 'Not stated in the supplied file; verify before redistribution.',
        usage: 'Spanish names and forms for the 214 classical radicals.',
      },
      {
        id: 'kanji-frequency',
        name: 'scriptin/kanji-frequency',
        url: 'https://github.com/scriptin/kanji-frequency',
        license: 'CC BY 4.0',
        usage: 'Aozora Bunko, news and Wikipedia frequency ranks (freq-aozora.csv, freq-news.csv, freq-wikipedia.csv).',
      },
      {
        id: 'jmdict',
        name: 'JMdict (EDRDG)',
        url: 'https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project',
        license: 'CC BY-SA 4.0',
        usage: 'All-kanji compound words, their readings and Spanish glosses (xml:lang="spa"); priority tags used as a commonness signal.',
      },
    ],
    editorialTags: {
      tourism:
        'Editorial tag: a kanji receives it when it appears in a curated tourism/travel vocabulary word (CURATED list in scripts/build-catalog.mjs). It is a learning selection, not a claim from an external source. Provenance stored per row: editorial:tourism-vocabulary-v1.',
      'final-fantasy-vi':
        'Not present in the generated catalog. A future verified source must be added with npm run ffvi:import (provenance and unique positive order); this catalog makes no claim about which kanji appear in Final Fantasy VI.',
    },
    migration: {
      file: `migrations/${MIGRATION_FILE}`,
      sha256: crypto.createHash('sha256').update(migrationSql, 'utf8').digest('hex'),
      bytes: Buffer.byteLength(migrationSql, 'utf8'),
    },
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const { kanji } = buildKanji()
  const kana = buildKana()
  const vocab = buildVocabulary(kanji)

  const catalog = {
    version: CATALOG_VERSION,
    kanji,
    vocabulary: vocab.vocabulary,
    kanji_vocabulary: vocab.links,
    kanji_tags: vocab.kanjiTags,
    kana,
  }

  const exampleCount = new Map()
  for (const link of catalog.kanji_vocabulary) {
    exampleCount.set(link.kanji_id, (exampleCount.get(link.kanji_id) ?? 0) + 1)
  }
  const examplesPerKanji = { 0: 0, 1: 0, 2: 0, 3: 0 }
  const missingExamples = []
  for (const k of catalog.kanji) {
    const n = exampleCount.get(k.id) ?? 0
    examplesPerKanji[n] += 1
    if (n === 0) missingExamples.push(k.id)
  }

  const migrationSql = buildCatalogSql(catalog)
  const metadata = buildMetadata(catalog, vocab.stats, migrationSql, examplesPerKanji, missingExamples)

  fs.mkdirSync(OUT, { recursive: true })
  fs.mkdirSync(path.dirname(MIGRATION_PATH), { recursive: true })
  fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog) + '\n', 'utf8')
  fs.writeFileSync(path.join(OUT, 'metadata.json'), JSON.stringify(metadata, null, 2) + '\n', 'utf8')
  fs.writeFileSync(MIGRATION_PATH, migrationSql, 'utf8')

  console.log('Catalog built')
  console.log('  kanji:', catalog.kanji.length)
  console.log('  vocabulary:', catalog.vocabulary.length, `(${vocab.stats.dedupedCandidates} candidates from ${vocab.stats.entriesWithSpanish} entries with Spanish glosses)`)
  console.log('  kanji_vocabulary:', catalog.kanji_vocabulary.length)
  console.log('  kanji_tags (tourism):', catalog.kanji_tags.length)
  console.log('  kana:', catalog.kana.length)
  console.log('  examples per kanji (0/1/2/3):', examplesPerKanji)
  console.log('  kanji without examples:', missingExamples.length, missingExamples.join(''))
  console.log('  migration:', path.relative(ROOT, MIGRATION_PATH), metadata.migration.sha256)
}

main()
