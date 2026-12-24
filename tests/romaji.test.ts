import { describe, expect, it } from 'vitest'
import { ALL_KANJI, ALL_VOCABULARY, getKanji, getVocabulary } from '../lib/catalog'
import {
  isRomajiAnswerCorrect,
  kanaToRomaji,
  normalizeAcceptedList,
  normalizeRomaji,
  romajiVariants,
} from '../lib/romaji'

const acceptedFor = (word: string): readonly string[] => {
  const entry = getVocabulary(word)
  if (!entry) throw new Error(`missing vocabulary fixture: ${word}`)
  return entry.accepted_romaji
}

describe('kanaToRomaji', () => {
  it('writes long vowels with macrons by default', () => {
    expect(kanaToRomaji('すいようび')).toBe('suiyōbi')
    expect(kanaToRomaji('すいどう')).toBe('suidō')
    expect(kanaToRomaji('がっこう')).toBe('gakkō')
    expect(kanaToRomaji('とうきょう')).toBe('tōkyō')
    expect(kanaToRomaji('じょおう')).toBe('jōu')
    expect(kanaToRomaji('スイヨウビ')).toBe('suiyōbi')
  })

  it('handles okurigana boundaries marked with a dot', () => {
    expect(kanaToRomaji('ひと.つ')).toBe('hitotsu')
    expect(kanaToRomaji('おお.きい')).toBe('ōkii')
    expect(kanaToRomaji('おも.う')).toBe('omou')
  })

  it('supports wāpuro and doubled-vowel styles', () => {
    expect(kanaToRomaji('すいようび', 'wapro')).toBe('suiyoubi')
    expect(kanaToRomaji('すいようび', 'double')).toBe('suiyoobi')
    expect(kanaToRomaji('がっこう', 'wapro')).toBe('gakkou')
    expect(kanaToRomaji('がっこう', 'double')).toBe('gakkoo')
    expect(kanaToRomaji('じょおう', 'wapro')).toBe('joou')
  })
})

describe('romajiVariants', () => {
  it('lists the display and common input spellings kept for each reading', () => {
    expect(romajiVariants('すいようび')).toEqual(['suiyōbi', 'suiyoubi', 'suiyoobi'])
    expect(romajiVariants('すいどう')).toEqual(['suidō', 'suidou', 'suidoo'])
    expect(romajiVariants('がっこう')).toEqual(['gakkō', 'gakkou', 'gakkoo'])
    expect(romajiVariants('とうきょう')).toEqual(['tōkyō', 'toukyou', 'tookyoo'])
    expect(romajiVariants('じょおう')).toEqual(['jōu', 'joou'])
  })

  it('keeps only spellings that normalize like the macron form', () => {
    for (const kana of ['すいようび', 'すいどう', 'がっこう', 'とうきょう', 'じょおう', 'おおきい', 'ひと.つ']) {
      const variants = romajiVariants(kana)
      const canonical = normalizeRomaji(variants[0])
      for (const variant of variants) expect(normalizeRomaji(variant)).toBe(canonical)
    }
  })
})

describe('normalizeRomaji', () => {
  it('treats macron, wāpuro and doubled long o as equivalent', () => {
    for (const value of ['suiyōbi', 'suiyoubi', 'suiyoobi']) {
      expect(normalizeRomaji(value)).toBe('suiyObi')
    }
    expect(normalizeRomaji('SUIYŌBI')).toBe('suiyObi')
    expect(normalizeRomaji('  suiyōbi  ')).toBe('suiyObi')
    // Full-width input (NFKC) is folded to the same answer.
    expect(normalizeRomaji('ＳＵＩＹŌＢＩ')).toBe('suiyObi')
  })

  it('never drops a required vowel', () => {
    expect(normalizeRomaji('suyōbi')).toBe('suyObi')
    expect(normalizeRomaji('suyōbi')).not.toBe(normalizeRomaji('suiyōbi'))
    expect(normalizeRomaji('suiyobi')).toBe('suiyobi')
    expect(normalizeRomaji('suiyobi')).not.toBe(normalizeRomaji('suiyōbi'))
  })

  it('normalizes long a/i/u/e, n apostrophe and syllabic m', () => {
    expect(normalizeRomaji('kādo')).toBe(normalizeRomaji('kaado'))
    expect(normalizeRomaji('Tōkyō')).toBe(normalizeRomaji('tookyoo'))
    expect(normalizeRomaji("shinbun")).toBe(normalizeRomaji('shimbun'))
    expect(normalizeRomaji("san'nin")).toBe(normalizeRomaji('sannin'))
    expect(normalizeRomaji('kōun')).toBe(normalizeRomaji('kooun'))
    expect(normalizeRomaji('kōun')).toBe(normalizeRomaji('kouun'))
  })

  it('distinguishes a long o followed by u from a short o followed by u', () => {
    expect(normalizeRomaji('kōun')).not.toBe(normalizeRomaji('koun'))
  })

  it('returns an empty string for blank input', () => {
    expect(normalizeRomaji('')).toBe('')
    expect(normalizeRomaji('   ')).toBe('')
    expect(isRomajiAnswerCorrect('   ', ['suiyōbi'])).toBe(false)
  })
})

describe('compounds validate their own reading only', () => {
  it('水曜日 accepts suiyōbi / suiyoubi / suiyoobi and nothing shorter', () => {
    const accepted = acceptedFor('水曜日')
    for (const answer of ['suiyōbi', 'suiyoubi', 'suiyoobi', 'SUIYŌBI', ' suiyoubi ']) {
      expect(isRomajiAnswerCorrect(answer, accepted), answer).toBe(true)
    }
    for (const answer of ['suyōbi', 'suiyobi', 'suiyo', 'suiyōb', 'suibi', 'suiyōbii', 'mizu', 'sui']) {
      expect(isRomajiAnswerCorrect(answer, accepted), answer).toBe(false)
    }
  })

  it('水道 accepts suidō / suidou / suidoo and rejects mizu/sui/suido', () => {
    const accepted = acceptedFor('水道')
    for (const answer of ['suidō', 'suidou', 'suidoo']) {
      expect(isRomajiAnswerCorrect(answer, accepted), answer).toBe(true)
    }
    for (const answer of ['suido', 'suidōdō', 'mizu', 'sui', 'michisuji']) {
      expect(isRomajiAnswerCorrect(answer, accepted), answer).toBe(false)
    }
  })

  it('学校 and 東京 accept the three long-vowel spellings', () => {
    for (const accepted of [acceptedFor('学校'), acceptedFor('東京')]) {
      const [macron, wapro, double] = accepted
      for (const answer of [macron, wapro, double, macron.toUpperCase()]) {
        expect(isRomajiAnswerCorrect(answer, accepted), answer).toBe(true)
      }
    }
    expect(isRomajiAnswerCorrect('gakko', acceptedFor('学校'))).toBe(false)
    expect(isRomajiAnswerCorrect('tokyo', acceptedFor('東京'))).toBe(false)
    expect(isRomajiAnswerCorrect('tōkyō', acceptedFor('東京'))).toBe(true)
  })

  it('does not borrow readings from the kanji that make up the word', () => {
    for (const word of ['水曜日', '水道', '海水浴']) {
      const accepted = acceptedFor(word)
      for (const answer of ['mizu', 'sui', 'umi', 'hi', 'nichi']) {
        expect(isRomajiAnswerCorrect(answer, accepted), `${word}: ${answer}`).toBe(false)
      }
    }
  })
})

describe('single kanji accept every registered on/kun reading', () => {
  it('水 accepts mizu and sui, and the catalog labels sui as secondary', () => {
    const mizu = getKanji('水')
    expect(mizu).toBeDefined()
    expect(mizu?.primary_romaji).toBe('mizu')
    expect(mizu?.secondary_romaji).toContain('sui')
    expect(mizu?.accepted_romaji).toEqual(expect.arrayContaining(['mizu', 'sui']))
    expect(isRomajiAnswerCorrect('mizu', mizu?.accepted_romaji ?? [])).toBe(true)
    expect(isRomajiAnswerCorrect('sui', mizu?.accepted_romaji ?? [])).toBe(true)
    expect(isRomajiAnswerCorrect('mizuu', mizu?.accepted_romaji ?? [])).toBe(false)
  })

  it('every reading of every one of the 2,136 kanji is accepted with all its variants', () => {
    const failures: string[] = []
    for (const kanji of ALL_KANJI) {
      allReadings: for (const reading of [...kanji.onyomi, ...kanji.kunyomi]) {
        for (const variant of romajiVariants(reading)) {
          if (!isRomajiAnswerCorrect(variant, kanji.accepted_romaji)) {
            failures.push(`${kanji.id} (${reading}): ${variant}`)
            break allReadings
          }
        }
      }
      for (const variant of kanji.accepted_romaji) {
        if (!isRomajiAnswerCorrect(variant, kanji.accepted_romaji)) {
          failures.push(`${kanji.id} accepted_romaji self-check: ${variant}`)
        }
      }
    }
    expect(failures).toEqual([])
  })

  it('every vocabulary word accepts all its stored variants and its primary romaji', () => {
    const failures: string[] = []
    for (const word of ALL_VOCABULARY) {
      if (!word.accepted_romaji.includes(word.primary_romaji)) {
        failures.push(`${word.id}: primary ${word.primary_romaji} missing from accepted_romaji`)
      }
      for (const variant of word.accepted_romaji) {
        if (!isRomajiAnswerCorrect(variant, word.accepted_romaji)) {
          failures.push(`${word.id}: ${variant}`)
        }
      }
    }
    expect(failures).toEqual([])
  })

  it('the stably anchored readings of 日 are all accepted', () => {
    const hi = getKanji('日')
    expect(hi).toBeDefined()
    for (const reading of [...(hi?.onyomi ?? []), ...(hi?.kunyomi ?? [])]) {
      for (const variant of romajiVariants(reading)) {
        expect(isRomajiAnswerCorrect(variant, hi?.accepted_romaji ?? []), `${reading} → ${variant}`).toBe(true)
      }
    }
  })
})

describe('normalizeAcceptedList', () => {
  it('removes duplicates that normalize identically and keeps the first spelling', () => {
    expect(normalizeAcceptedList(['suiyōbi', 'suiyoubi', 'suiyoobi', 'Suiyōbi', 'suyōbi'])).toEqual([
      'suiyōbi',
      'suyōbi',
    ])
  })
})
