/** Small display and error-message helpers shared by the pages. */
import type { GameMode, KanaFilter, KanaScript, SessionItemType } from './types'

export const MODE_LABELS: Record<GameMode, string> = {
  repaso: 'Repaso',
  nuevos: 'Aprender nuevos',
  libre: 'Repaso libre',
  kana: 'Kana',
}

export const ITEM_TYPE_LABELS: Record<SessionItemType, string> = {
  kanji: 'Kanji',
  vocab: 'Vocabulario',
  kana: 'Kana',
  mixto: 'Kanji y vocabulario',
}

export const KANA_SCRIPT_LABELS: Record<KanaScript, string> = {
  hiragana: 'Hiragana',
  katakana: 'Katakana',
}

export const KANA_GROUP_LABELS: Record<KanaFilter, string> = {
  todos: 'Todos',
  seion: 'Seion',
  dakuten: 'Dakuten',
  handakuten: 'Handakuten',
  yoon: 'Yōon',
}

export function isKanaScript(value: string | null): value is KanaScript {
  return value === 'hiragana' || value === 'katakana'
}

export function isKanaFilter(value: string | null): value is KanaFilter {
  return (
    value === 'todos' ||
    value === 'seion' ||
    value === 'dakuten' ||
    value === 'handakuten' ||
    value === 'yoon'
  )
}

const dateFormatter = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const timeFormatter = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' })

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** "hoy 14:05", "mañana 09:00", "ayer 22:10" or "24 dic 2026, 14:05". */
export function formatDateTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const time = timeFormatter.format(date)
  const dayDiff = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000)
  if (dayDiff === 0) return `hoy ${time}`
  if (dayDiff === 1) return `mañana ${time}`
  if (dayDiff === -1) return `ayer ${time}`
  return `${dateFormatter.format(date)}, ${time}`
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return dateFormatter.format(date)
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: 'Correo o contraseña incorrectos.',
  invalid_email_or_password: 'Correo o contraseña incorrectos.',
  invalid_password: 'Correo o contraseña incorrectos.',
  user_already_exists: 'Ya existe una cuenta con ese correo.',
  user_already_exists_use_another_email: 'Ya existe una cuenta con ese correo.',
  email_exists: 'Ya existe una cuenta con ese correo.',
  weak_password: 'La contraseña es demasiado corta.',
  password_too_short: 'La contraseña es demasiado corta.',
  password_too_long: 'La contraseña es demasiado larga.',
  invalid_email: 'El correo electrónico no es válido.',
  email_address_invalid: 'El correo electrónico no es válido.',
  email_not_verified: 'Debes verificar tu correo antes de entrar.',
  email_not_confirmed: 'Debes verificar tu correo antes de entrar.',
  over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
  too_many_requests: 'Demasiados intentos. Espera unos minutos.',
  invalid_token: 'El enlace no es válido o ha caducado. Solicita otro.',
  token_expired: 'El enlace no es válido o ha caducado. Solicita otro.',
  signup_disabled: 'El registro está desactivado.',
  email_provider_disabled: 'El envío de correos no está configurado en este backend.',
  provider_disabled: 'El proveedor no está configurado en este backend.',
}

interface ErrorLike {
  code?: unknown
  message?: unknown
  status?: unknown
}

/** Turn an AuthError (or any thrown value) into a short Spanish message. */
export function authErrorMessage(error: unknown, fallback = 'No se pudo completar la operación.'): string {
  if (!error) return fallback
  if (typeof error === 'string') return error
  const value = error as ErrorLike
  const code = typeof value.code === 'string' ? value.code.toLowerCase() : ''
  if (code && AUTH_ERROR_MESSAGES[code]) return AUTH_ERROR_MESSAGES[code]
  if (value.status === 429) return 'Demasiados intentos. Espera unos minutos.'
  if (code === 'invalid_callback_url') return 'La URL de retorno no está permitida por el backend.'
  if (typeof value.message === 'string' && value.message.trim()) return value.message
  return fallback
}

/** Short, human description of any thrown error for data API failures. */
export function dataErrorMessage(error: unknown, fallback = 'No se pudo conectar con el servidor.'): string {
  if (!error) return fallback
  if (error instanceof Error && error.message.trim()) return error.message
  if (typeof error === 'object') {
    const value = error as ErrorLike
    if (typeof value.message === 'string' && value.message.trim()) return value.message
  }
  return fallback
}
