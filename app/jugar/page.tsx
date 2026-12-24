'use client'

/**
 * Game screen. While playing it shows ONLY: timer, Japanese prompt, romaji
 * input, the immediate result and a discreet manual finish button. No header,
 * score or progress.
 *
 * URL (reload-safe):
 *   /jugar?modo=repaso | libre
 *   /jugar?modo=nuevos&items=水,日,...
 *   /jugar?modo=kana&script=hiragana|katakana&grupo=todos|seion|dakuten|handakuten|yoon
 */
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { RequireAuth } from '@/components/require-auth'
import {
  createSession,
  fetchAllProgress,
  finishSession,
  recordAttempt,
} from '@/lib/api'
import { toFsrsSnapshot, reviewFsrs } from '@/lib/fsrs'
import { dataErrorMessage, isKanaFilter, isKanaScript } from '@/lib/format'
import {
  LAST_SUMMARY_KEY,
  addSessionAnswer,
  buildFinishOutcome,
  buildFreePool,
  buildKanaPool,
  buildNewPool,
  buildReviewPool,
  canAcceptAnswer,
  claimFinish,
  createGamePicker,
  createSessionStats,
  type GameItem,
  type GamePicker,
  type SessionStats,
} from '@/lib/game'
import { isRomajiAnswerCorrect } from '@/lib/romaji'
import { INITIAL_SECONDS, applyAnswerToDeadline, remainingSecondsAt } from '@/lib/timer'
import type {
  FsrsSnapshot,
  GameMode,
  GameSessionRow,
  SessionItemType,
} from '@/lib/types'

/** How long the immediate result stays on screen before the next question. */
const FEEDBACK_MS = 700
const TICK_MS = 100

interface GamePlan {
  mode: GameMode
  itemType: SessionItemType
  pool: GameItem[]
}

export default function PlayPage() {
  return (
    <RequireAuth>
      <Suspense
        fallback={
          <main className="game">
            <p className="muted">Preparando…</p>
          </main>
        }
      >
        <PlayContent />
      </Suspense>
    </RequireAuth>
  )
}

function PlayContent() {
  const params = useSearchParams()
  const queryString = params.toString()
  const [plan, setPlan] = useState<GamePlan | null>(null)
  const [planError, setPlanError] = useState('')

  useEffect(() => {
    let cancelled = false
    const search = new URLSearchParams(queryString)
    const modo = search.get('modo') ?? ''
    setPlan(null)
    setPlanError('')

    async function resolvePlan() {
      if (modo === 'nuevos') {
        const ids = (search.get('items') ?? '')
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
        const pool = buildNewPool(ids)
        if (cancelled) return
        if (pool.length === 0) {
          setPlanError(
            'No hay kanji válidos para esta partida. Vuelve a «Aprender nuevos» y elige los kanji.',
          )
          return
        }
        setPlan({ mode: 'nuevos', itemType: 'kanji', pool })
        return
      }
      if (modo === 'repaso' || modo === 'libre') {
        const rows = await fetchAllProgress()
        if (cancelled) return
        const pool =
          modo === 'repaso' ? buildReviewPool(rows, Date.now()) : buildFreePool(rows)
        if (pool.length === 0) {
          setPlanError(
            modo === 'repaso'
              ? 'No hay elementos pendientes para repasar ahora mismo.'
              : 'Todavía no has estudiado ningún elemento. Empieza por «Aprender nuevos».',
          )
          return
        }
        setPlan({ mode: modo, itemType: 'mixto', pool })
        return
      }
      if (modo === 'kana') {
        const scriptParam = search.get('script')
        const script = isKanaScript(scriptParam) ? scriptParam : 'hiragana'
        const groupParam = search.get('grupo')
        const group = isKanaFilter(groupParam) ? groupParam : 'todos'
        const pool = buildKanaPool(script, group)
        if (cancelled) return
        if (pool.length === 0) {
          setPlanError('No hay kana para esta combinación de script y grupo.')
          return
        }
        setPlan({ mode: 'kana', itemType: 'kana', pool })
        return
      }
      setPlanError('Modo de juego no reconocido.')
    }

    resolvePlan().catch((caught) => {
      if (!cancelled) {
        setPlanError(dataErrorMessage(caught, 'No se pudo preparar la partida.'))
      }
    })
    return () => {
      cancelled = true
    }
  }, [queryString])

  if (planError) {
    return (
      <main className="game">
        <p>{planError}</p>
        <p>
          <Link href="/">Volver al inicio</Link>
        </p>
      </main>
    )
  }

  if (!plan) {
    return (
      <main className="game">
        <p className="muted">Preparando…</p>
      </main>
    )
  }

  return <GameRunner key={queryString} plan={plan} />
}

type Phase = 'starting' | 'playing' | 'finishing' | 'error'

interface Feedback {
  correct: boolean
  expected: string
}

function GameRunner({ plan }: { plan: GamePlan }) {
  const { mode, itemType, pool } = plan
  const router = useRouter()

  const [phase, setPhase] = useState<Phase>('starting')
  const [error, setError] = useState('')
  const [secondsLeft, setSecondsLeft] = useState(INITIAL_SECONDS)
  const [current, setCurrent] = useState<GameItem | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)

  const sessionRef = useRef<GameSessionRow | null>(null)
  const deadlineRef = useRef(0)
  const pickerRef = useRef<GamePicker<GameItem> | null>(null)
  const busyRef = useRef(false)
  const shownAtRef = useRef(0)
  const statsRef = useRef<SessionStats>(createSessionStats())
  const attemptedRef = useRef(new Set<string>())
  const fsrsRef = useRef(new Map<string, FsrsSnapshot | null>())
  const inputRef = useRef<HTMLInputElement>(null)
  const mountedRef = useRef(true)
  const startingRef = useRef(false)
  const endedRef = useRef(false)
  const finishRequestedRef = useRef(false)
  const finishAtRef = useRef<number | null>(null)

  // Create the session once, then show the first prompt.
  useEffect(() => {
    mountedRef.current = true
    if (!startingRef.current) {
      startingRef.current = true
      ;(async () => {
        try {
          const [session, rows] = await Promise.all([
            createSession({ mode, itemType, plannedSeconds: INITIAL_SECONDS }),
            mode === 'repaso' || mode === 'libre'
              ? fetchAllProgress()
              : Promise.resolve([]),
          ])
          for (const row of rows) {
            fsrsRef.current.set(`${row.item_type}:${row.item_id}`, toFsrsSnapshot(row))
          }
          if (!mountedRef.current) return
          sessionRef.current = session
          deadlineRef.current = Date.now() + INITIAL_SECONDS * 1000
          setSecondsLeft(INITIAL_SECONDS)
          const picker = createGamePicker(pool)
          pickerRef.current = picker
          const first = picker.next()
          setCurrent(first)
          shownAtRef.current = performance.now()
          setPhase('playing')
        } catch (caught) {
          if (!mountedRef.current) return
          setError(dataErrorMessage(caught, 'No se pudo iniciar la partida.'))
          setPhase('error')
        }
      })()
    }
    return () => {
      mountedRef.current = false
    }
  }, [mode, itemType, pool])

  const finish = useCallback(async () => {
    if (!claimFinish(endedRef)) return
    finishRequestedRef.current = false
    const session = sessionRef.current
    if (!session) {
      endedRef.current = false
      finishAtRef.current = null
      return
    }
    busyRef.current = true
    setBusy(true)
    setFeedback(null)
    setPhase('finishing')

    const endedAtMs = finishAtRef.current ?? Date.now()
    finishAtRef.current = null
    const { finish: payload, summary } = buildFinishOutcome({
      sessionId: session.id,
      mode,
      itemType,
      plannedSeconds: session.planned_seconds,
      startedAt: session.started_at,
      deadlineMs: deadlineRef.current,
      endedAtMs,
      stats: statsRef.current,
    })
    setSecondsLeft(payload.remaining_seconds)

    try {
      await finishSession(session.id, payload)
      try {
        window.sessionStorage.setItem(LAST_SUMMARY_KEY, JSON.stringify(summary))
      } catch {
        // Storage may be unavailable (private mode); /resumen falls back to the database.
      }
      router.replace('/resumen')
    } catch (caught) {
      if (!mountedRef.current) return
      endedRef.current = false
      setError(dataErrorMessage(caught, 'No se pudo guardar la partida. Revisa tu conexión.'))
      setPhase('error')
    }
  }, [mode, itemType, router])

  const requestFinish = useCallback(() => {
    if (phase !== 'playing' || endedRef.current) return
    if (busyRef.current) {
      // Stop the timer now; the in-flight answer finishes saving and then ends the game.
      if (finishRequestedRef.current) return
      const requestedAt = Date.now()
      finishRequestedRef.current = true
      finishAtRef.current = requestedAt
      setSecondsLeft(remainingSecondsAt(deadlineRef.current, requestedAt))
      setPhase('finishing')
      return
    }
    void finish()
  }, [phase, finish])

  // Absolute-deadline ticker; never drifts even if timers are throttled.
  useEffect(() => {
    if (phase !== 'playing') return
    const tick = () => {
      if (endedRef.current || finishRequestedRef.current) return
      const now = Date.now()
      const left = remainingSecondsAt(deadlineRef.current, now)
      setSecondsLeft(left)
      if (left <= 0 && !busyRef.current) void finish()
    }
    tick()
    const id = window.setInterval(tick, TICK_MS)
    return () => window.clearInterval(id)
  }, [phase, finish])

  // Keep focus on the input for the next question.
  useEffect(() => {
    if (phase === 'playing' && !feedback) inputRef.current?.focus()
  }, [phase, feedback, current])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canAcceptAnswer(phase, busyRef.current, endedRef.current)) return
    const item = current
    const session = sessionRef.current
    if (!item || !session) return
    const submitted = input.trim()
    if (!submitted) return

    busyRef.current = true
    setBusy(true)

    const nowMs = Date.now()
    const answeredAt = performance.now()
    const correct = isRomajiAnswerCorrect(submitted, item.accepted)
    const responseMs = Math.max(0, Math.round(answeredAt - shownAtRef.current))

    const stats = statsRef.current
    addSessionAnswer(stats, item.key, correct)
    pickerRef.current?.answer(correct)

    // FSRS advances at most once per element in this session, from the first answer.
    const attemptKey = `${item.item_type}:${item.item_id}`
    const firstAttempt = !attemptedRef.current.has(attemptKey)
    attemptedRef.current.add(attemptKey)
    const previous = fsrsRef.current.get(attemptKey) ?? null
    let fsrsForRpc: FsrsSnapshot
    if (firstAttempt) {
      const next = reviewFsrs(previous, correct, new Date(nowMs))
      fsrsRef.current.set(attemptKey, next)
      fsrsForRpc = next
    } else {
      // Later answers are only logged; the database ignores FSRS fields when not counted.
      fsrsForRpc = previous ?? reviewFsrs(null, correct, new Date(nowMs))
    }

    setFeedback({ correct, expected: item.expected })
    setInput('')
    deadlineRef.current = applyAnswerToDeadline(deadlineRef.current, nowMs, correct)
    setSecondsLeft(remainingSecondsAt(deadlineRef.current, nowMs))

    try {
      await recordAttempt({
        sessionId: session.id,
        itemType: item.item_type,
        itemId: item.item_id,
        prompt: item.prompt,
        expected: item.expected,
        submitted,
        correct,
        responseMs,
        fsrs: fsrsForRpc,
      })
    } catch (caught) {
      if (!mountedRef.current) return
      endedRef.current = true
      finishRequestedRef.current = false
      finishAtRef.current = null
      setError(dataErrorMessage(caught, 'No se pudo guardar el intento. Revisa tu conexión.'))
      setPhase('error')
      return
    }

    if (!mountedRef.current) return
    if (finishRequestedRef.current) {
      setFeedback(null)
      await finish()
      return
    }

    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, FEEDBACK_MS)
    })
    if (!mountedRef.current || endedRef.current) return
    if (finishRequestedRef.current) {
      setFeedback(null)
      await finish()
      return
    }

    if (Date.now() >= deadlineRef.current) {
      setFeedback(null)
      await finish()
      return
    }

    const next = pickerRef.current?.next() ?? null
    setFeedback(null)
    setCurrent(next)
    shownAtRef.current = performance.now()
    busyRef.current = false
    setBusy(false)
  }

  if (phase === 'starting') {
    return (
      <main className="game">
        <p className="muted">Preparando…</p>
      </main>
    )
  }

  if (phase === 'error') {
    return (
      <main className="game">
        <p>{error}</p>
        <p>
          <Link href="/">Volver al inicio</Link>
        </p>
      </main>
    )
  }

  const locked = busy || phase !== 'playing'

  return (
    <main className="game">
      <div
        className="timer"
        role="timer"
        aria-label={`Tiempo restante: ${secondsLeft} segundos`}
      >
        {secondsLeft}
      </div>
      <div className="prompt" lang="ja">
        {current?.prompt}
      </div>
      <form className="answer" onSubmit={handleSubmit} autoComplete="off">
        <input
          ref={inputRef}
          className="answer-input"
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          disabled={locked}
          aria-label="Respuesta en romaji"
          placeholder="romaji"
          autoFocus
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          lang="ja-Latn"
        />
      </form>
      <div
        className={`feedback ${feedback ? (feedback.correct ? 'ok' : 'bad') : ''}`}
        role="status"
        aria-live="polite"
      >
        {feedback
          ? feedback.correct
            ? 'Correcto'
            : `Incorrecto · ${feedback.expected}`
          : '\u00a0'}
      </div>
      <button
        type="button"
        className="game-finish"
        onClick={requestFinish}
        disabled={phase !== 'playing'}
      >
        Terminar juego
      </button>
    </main>
  )
}
