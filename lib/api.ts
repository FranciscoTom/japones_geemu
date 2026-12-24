/**
 * Data API calls. Every user-scoped table is protected by RLS on auth.uid();
 * the client never sends a user id — owner columns default to auth.uid().
 */
import { getBackend } from './backend'
import { INITIAL_SECONDS } from './timer'
import type {
  FsrsSnapshot,
  GameMode,
  GameSessionRow,
  ItemType,
  ProgressRow,
  ReviewLogRow,
  SessionItemType,
  SessionStatus,
} from './types'

const PAGE_SIZE = 1000

function fail(error: unknown, message: string): never {
  console.error('[api]', error)
  throw new Error(message)
}

/** One of the signed-in user's game sessions (RLS hides other users' rows). */
export async function fetchSession(id: string): Promise<GameSessionRow | null> {
  const { data, error } = await getBackend()
    .from('game_sessions')
    .select('*')
    .eq('id', id)
    .limit(1)
  if (error) fail(error, 'No se pudo cargar la partida.')
  return ((data ?? []) as GameSessionRow[])[0] ?? null
}

/** All progress rows of the signed-in user, fetched in pages until empty. */
export async function fetchAllProgress(): Promise<ProgressRow[]> {
  const backend = getBackend()
  const rows: ProgressRow[] = []
  let from = 0
  for (;;) {
    const { data, error } = await backend
      .from('user_progress')
      .select('*')
      .order('item_type', { ascending: true })
      .order('item_id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)
    if (error) fail(error, 'No se pudo cargar tu progreso.')
    const page = (data ?? []) as ProgressRow[]
    if (page.length === 0) break
    rows.push(...page)
    from += page.length
  }
  return rows
}

export interface SessionStart {
  mode: GameMode
  itemType: SessionItemType
  plannedSeconds?: number
}

export async function createSession(input: SessionStart): Promise<GameSessionRow> {
  const planned = input.plannedSeconds ?? INITIAL_SECONDS
  const { data, error } = await getBackend()
    .from('game_sessions')
    .insert({
      mode: input.mode,
      item_type: input.itemType,
      status: 'en_curso',
      planned_seconds: planned,
      elapsed_seconds: 0,
      remaining_seconds: planned,
      total_answers: 0,
      correct_answers: 0,
      wrong_answers: 0,
      unique_items: 0,
    })
    .select('*')
    .single()
  if (error || !data) fail(error, 'No se pudo iniciar la partida.')
  return data as GameSessionRow
}

export interface SessionFinish {
  status: 'completada'
  elapsed_seconds: number
  remaining_seconds: number
  total_answers: number
  correct_answers: number
  wrong_answers: number
  unique_items: number
  ended_at: string
}

export async function finishSession(id: string, patch: SessionFinish): Promise<GameSessionRow> {
  const { data, error } = await getBackend()
    .from('game_sessions')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single()
  if (error || !data) fail(error, 'No se pudo guardar la partida.')
  return data as GameSessionRow
}

export interface RecordAttemptInput {
  sessionId: string
  itemType: ItemType
  itemId: string
  prompt: string
  expected: string
  submitted: string
  correct: boolean
  responseMs: number
  /** FSRS card after this answer (only applied by the database if counted). */
  fsrs: FsrsSnapshot
}

export interface RecordAttemptResult {
  logId: number
  /** True when this was the first attempt on the element in this session. */
  counted: boolean
}

/**
 * Log one attempt and (first attempt per element/session only) update FSRS
 * progress atomically in PostgreSQL via public.record_attempt.
 */
export async function recordAttempt(input: RecordAttemptInput): Promise<RecordAttemptResult> {
  const fsrs = input.fsrs
  const { data, error } = await getBackend().rpc('record_attempt', {
    p_session_id: input.sessionId,
    p_item_type: input.itemType,
    p_item_id: input.itemId,
    p_prompt: input.prompt,
    p_expected: input.expected,
    p_submitted: input.submitted,
    p_correct: input.correct,
    p_response_ms: input.responseMs,
    p_due: fsrs.due,
    p_stability: fsrs.stability,
    p_difficulty: fsrs.difficulty,
    p_elapsed_days: fsrs.elapsed_days,
    p_scheduled_days: fsrs.scheduled_days,
    p_learning_steps: fsrs.learning_steps,
    p_reps: fsrs.reps,
    p_lapses: fsrs.lapses,
    p_state: fsrs.state,
    p_last_review: fsrs.last_review,
  })
  if (error) fail(error, 'No se pudo guardar el intento.')
  const row = (Array.isArray(data) ? data[0] : data) as
    | { log_id?: number | string; counted?: boolean }
    | null
    | undefined
  if (!row) fail(null, 'No se pudo guardar el intento.')
  return { logId: Number(row.log_id), counted: Boolean(row.counted) }
}

export async function fetchSessionLogs(sessionId: string): Promise<ReviewLogRow[]> {
  const { data, error } = await getBackend()
    .from('review_logs')
    .select('*')
    .eq('session_id', sessionId)
    .order('id', { ascending: true })
  if (error) fail(error, 'No se pudo cargar el resumen.')
  return (data ?? []) as ReviewLogRow[]
}

export async function fetchRecentSessions(
  limit = 10,
  status?: SessionStatus,
): Promise<GameSessionRow[]> {
  let query = getBackend()
    .from('game_sessions')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(limit)
  if (status) query = query.eq('status', status)
  const { data, error } = await query
  if (error) fail(error, 'No se pudo cargar las partidas.')
  return (data ?? []) as GameSessionRow[]
}

export async function fetchRecentLogs(limit = 30): Promise<ReviewLogRow[]> {
  const { data, error } = await getBackend()
    .from('review_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit)
  if (error) fail(error, 'No se pudo cargar el historial.')
  return (data ?? []) as ReviewLogRow[]
}
