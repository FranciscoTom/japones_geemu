/** Browser speech synthesis for the small pronunciation buttons (ja-JP). */

/** KANJIDIC readings mark okurigana boundaries/affixes with dots and hyphens. */
export function speakableReading(reading: string): string {
  return reading.replace(/[.\-]/g, '')
}

/** Speak Japanese text with the browser voice. Returns false if unavailable. */
export function speakJapanese(text: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false
  const value = text.trim()
  if (!value) return false
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(value)
    utterance.lang = 'ja-JP'
    utterance.rate = 0.9
    window.speechSynthesis.speak(utterance)
    return true
  } catch {
    return false
  }
}
