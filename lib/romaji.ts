/**
 * Kana → Hepburn romaji and answer normalization.
 *
 * Display forms use macrons (すいようび → suiyōbi). Answers accept macrons,
 * wāpuro-style long vowels (suiyoubi), doubled vowels (suiyoobi), n',
 * syllabic m before b/p/m, case and outer whitespace. Required vowels are
 * never dropped (suyōbi is not accepted for 水曜日).
 */

export type RomajiStyle = 'macron' | 'wapro' | 'double'

const BASE: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',
}

const COMBOS: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo',
  てぃ: 'ti', でぃ: 'di', とぅ: 'tu', どぅ: 'du',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
  しぇ: 'she', じぇ: 'je', ちぇ: 'che',
  つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
  くぁ: 'kwa', くぃ: 'kwi', くぇ: 'kwe', くぉ: 'kwo',
  ぐぁ: 'gwa', ぐぃ: 'gwi', ぐぇ: 'gwe', ぐぉ: 'gwo',
}

const SMALL_Y: Record<string, string> = { ゃ: 'ya', ゅ: 'yu', ょ: 'yo' }

/** Katakana (including ヴ and small kana) → hiragana; other characters pass through. */
export function katakanaToHiragana(value: string): string {
  let out = ''
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCodePoint(code - 0x60)
    } else if (code === 0x30f7) out += 'ゔぁ'
    else if (code === 0x30f8) out += 'ゔぃ'
    else if (code === 0x30f9) out += 'ゔぇ'
    else if (code === 0x30fa) out += 'ゔぉ'
    else if (code === 0x30fc) out += 'ー'
    else out += ch
  }
  return out
}

type Unit =
  | { kind: 'mora'; text: string }
  | { kind: 'n' }
  | { kind: 'sokuon' }
  | { kind: 'long' }
  | { kind: 'dot' }
  | { kind: 'break' }

function parseUnits(input: string): Unit[] {
  const s = katakanaToHiragana(input.trim())
  const units: Unit[] = []
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '.') {
      units.push({ kind: 'dot' })
      continue
    }
    if (ch === ' ' || ch === '\u3000' || ch === '・') {
      units.push({ kind: 'break' })
      continue
    }
    if (ch === 'っ') {
      units.push({ kind: 'sokuon' })
      continue
    }
    if (ch === 'ー') {
      units.push({ kind: 'long' })
      continue
    }
    if (ch === 'ん') {
      units.push({ kind: 'n' })
      continue
    }
    const pair = ch + (s[i + 1] ?? '')
    if (COMBOS[pair]) {
      units.push({ kind: 'mora', text: COMBOS[pair] })
      i++
      continue
    }
    if (BASE[ch]) {
      units.push({ kind: 'mora', text: BASE[ch] })
      continue
    }
    if (SMALL_Y[ch]) {
      units.push({ kind: 'mora', text: SMALL_Y[ch] })
    }
    // Unknown characters (e.g. stray kanji) are ignored.
  }
  return units
}

function rawSegment(units: Unit[]): string {
  let out = ''
  let pendingSokuon = false
  for (let i = 0; i < units.length; i++) {
    const u = units[i]
    if (u.kind === 'break' || u.kind === 'dot') continue
    if (u.kind === 'sokuon') {
      pendingSokuon = true
      continue
    }
    if (u.kind === 'long') {
      const prev = out.match(/[aiueo]$/)
      if (prev) out += prev[0]
      pendingSokuon = false
      continue
    }
    if (u.kind === 'n') {
      const next = units[i + 1]
      const needsApostrophe =
        next?.kind === 'mora' && /^[aiueoy]/.test(next.text)
      out += needsApostrophe ? "n'" : 'n'
      pendingSokuon = false
      continue
    }
    let text = u.text
    if (pendingSokuon) {
      text = (text.startsWith('ch') ? 't' : text[0]) + text
      pendingSokuon = false
    }
    out += text
  }
  return out
}

function applyStyle(raw: string, style: RomajiStyle): string {
  if (style === 'wapro') return raw
  if (style === 'double') return raw.replace(/ou/g, 'oo')
  return raw
    .replace(/ou|oo/g, 'ō')
    .replace(/uu/g, 'ū')
    .replace(/aa/g, 'ā')
    .replace(/ii/g, 'ī')
    .replace(/ee/g, 'ē')
}

/**
 * Convert kana to Hepburn romaji.
 * A dot marks an okurigana boundary in KANJIDIC2 readings (おも.う → omou,
 * とお.る → tōru). Long-vowel spelling applies to the stem before the first
 * dot; okurigana after it is written plainly (おお.きい → ōkii).
 */
export function kanaToRomaji(input: string, style: RomajiStyle = 'macron'): string {
  const units = parseUnits(input)
  const segments: Unit[][] = [[]]
  for (const u of units) {
    if (u.kind === 'break') segments.push([])
    else segments[segments.length - 1].push(u)
  }
  return segments
    .map((segment) => {
      const dot = segment.findIndex((u) => u.kind === 'dot')
      if (dot === -1) return applyStyle(rawSegment(segment), style)
      const stem = applyStyle(rawSegment(segment.slice(0, dot)), style)
      const rest = rawSegment(segment.slice(dot + 1))
      return stem + rest
    })
    .join('')
}

/**
 * Display and common input spellings for a reading: suiyōbi, suiyoubi, suiyoobi.
 * A spelling is kept only when it normalizes to the same answer as the macron
 * form, so every stored variant is genuinely accepted by the validator.
 * (Rare triple-vowel readings such as じょおう are inherently ambiguous in
 * wāpuro and doubled notation; their non-equivalent spelling is left out.)
 */
export function romajiVariants(kana: string): string[] {
  const candidates = (['macron', 'wapro', 'double'] as const).map((style) =>
    kanaToRomaji(kana, style),
  )
  const canonical = normalizeRomaji(candidates[0])
  const out: string[] = []
  const seen = new Set<string>()
  for (const value of candidates) {
    if (!value || seen.has(value) || normalizeRomaji(value) !== canonical) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

/** Normalize a romaji answer for comparison. Never drops a required vowel. */
export function normalizeRomaji(value: string): string {
  let s = value.normalize('NFKC').trim().toLowerCase()
  s = s.replace(/[’']/g, '')

  // Long o is written ō, ou (wāpuro) or oo (doubled). Tokenize left to right
  // so that "oo" is consumed as one long vowel and a following "u" is kept:
  // kōun, kouun and kooun all canonicalize to "kOun" (long o + u), while
  // suiyōbi, suiyoubi and suiyoobi all become "suiyObi".
  let canonical = ''
  for (let i = 0; i < s.length; i++) {
    const pair = s.slice(i, i + 2)
    if (s[i] === 'ō' || pair === 'ou' || pair === 'oo') {
      canonical += 'O'
      if (s[i] !== 'ō') i += 1
    } else {
      canonical += s[i]
    }
  }
  s = canonical
  s = s.replace(/ā/g, 'aa').replace(/ī/g, 'ii').replace(/ū/g, 'uu').replace(/ē/g, 'ee')
  // Syllabic m before b, p, m is written n in modified Hepburn.
  s = s.replace(/m(?=[bpm])/g, 'n')
  return s
}

export function isRomajiAnswerCorrect(input: string, accepted: readonly string[]): boolean {
  const normalized = normalizeRomaji(input)
  if (!normalized) return false
  return accepted.some((variant) => normalizeRomaji(variant) === normalized)
}

export function normalizeAcceptedList(accepted: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of accepted) {
    const key = normalizeRomaji(raw)
    if (key && !seen.has(key)) {
      seen.add(key)
      out.push(raw)
    }
  }
  return out
}
