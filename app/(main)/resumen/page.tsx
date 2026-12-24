'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { RequireAuth } from '@/components/require-auth'
import { ErrorNotice } from '@/components/ui'
import { fetchAllProgress, fetchRecentSessions, fetchSession, fetchSessionLogs } from '@/lib/api'
import { CATALOG_UNIVERSE } from '@/lib/catalog'
import { dataErrorMessage, formatDateTime, ITEM_TYPE_LABELS, MODE_LABELS } from '@/lib/format'
import { LAST_SUMMARY_KEY } from '@/lib/game'
import { summarizeProgress } from '@/lib/progress'
import type { GameSessionRow, ProgressRow, ReviewLogRow, SessionSummary } from '@/lib/types'

export default function SummaryPage() {
  return (
    <RequireAuth>
      <SummaryContent />
    </RequireAuth>
  )
}

type Status = 'loading' | 'ready' | 'empty' | 'error'

function SummaryContent() {
  const [status, setStatus] = useState<Status>('loading')
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [session, setSession] = useState<GameSessionRow | null>(null)
  const [logs, setLogs] = useState<ReviewLogRow[]>([])
  const [progress, setProgress] = useState<ProgressRow[]>([])

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setError('')
    ;(async () => {
      try {
        let found: GameSessionRow | null = null
        let savedId = ''
        try {
          const raw = window.sessionStorage.getItem(LAST_SUMMARY_KEY)
          if (raw) savedId = (JSON.parse(raw) as Partial<SessionSummary>).sessionId ?? ''
        } catch {
          savedId = ''
        }
        if (savedId) {
          const row = await fetchSession(savedId)
          if (row && row.status === 'completada') found = row
        }
        if (!found) {
          const recent = await fetchRecentSessions(1, 'completada')
          found = recent[0] ?? null
        }
        if (!found) {
          if (!cancelled) setStatus('empty')
          return
        }
        const [sessionLogs, rows] = await Promise.all([
          fetchSessionLogs(found.id),
          fetchAllProgress(),
        ])
        if (cancelled) return
        setSession(found)
        setLogs(sessionLogs)
        setProgress(rows)
        setStatus('ready')
      } catch (caught) {
        if (cancelled) return
        setError(dataErrorMessage(caught, 'No se pudo cargar el resumen.'))
        setStatus('error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [attempt])

  const progressSummary = useMemo(
    () => (progress.length > 0 ? summarizeProgress(progress, CATALOG_UNIVERSE, Date.now()) : null),
    [progress],
  )

  const failedItems = useMemo(() => {
    const unique = new Map<string, ReviewLogRow>()
    for (const log of logs) {
      if (log.correct) continue
      const key = `${log.item_type}:${log.item_id}`
      if (!unique.has(key)) unique.set(key, log)
    }
    return [...unique.values()]
  }, [logs])

  if (status === 'loading') {
    return (
      <>
        <h1>Resumen</h1>
        <p className="muted">Cargando…</p>
      </>
    )
  }

  if (status === 'error') {
    return (
      <>
        <h1>Resumen</h1>
        <ErrorNotice message={error} onRetry={() => setAttempt((value) => value + 1)} />
        <p>
          <Link href="/">Volver al inicio</Link>
        </p>
      </>
    )
  }

  if (status === 'empty' || !session) {
    return (
      <>
        <h1>Resumen</h1>
        <p>Todavía no hay partidas completadas.</p>
        <p>
          <Link className="btn" href="/">
            Volver al inicio
          </Link>
        </p>
      </>
    )
  }

  return (
    <>
      <h1>Resumen</h1>
      <p className="muted">
        {MODE_LABELS[session.mode]} · {formatDateTime(session.ended_at ?? session.started_at)}
      </p>

      <dl className="stats">
        <div>
          <dt>Aciertos</dt>
          <dd>
            {session.correct_answers} / {session.total_answers}
          </dd>
        </div>
        <div>
          <dt>Fallos</dt>
          <dd>{session.wrong_answers}</dd>
        </div>
        <div>
          <dt>Elementos distintos</dt>
          <dd>{session.unique_items}</dd>
        </div>
        <div>
          <dt>Tiempo jugado</dt>
          <dd>{session.elapsed_seconds} s</dd>
        </div>
      </dl>

      <section className="section" aria-labelledby="reforzar-title">
        <h2 id="reforzar-title">Para reforzar</h2>
        {failedItems.length === 0 ? (
          <p className="muted">Sin fallos en esta partida.</p>
        ) : (
          <ul className="list">
            {failedItems.map((log) => (
              <li key={`${log.item_type}:${log.item_id}`}>
                <span>
                  <span className="prompt-ja" lang="ja">
                    {log.prompt}
                  </span>{' '}
                  <span className="bad-text">→ {log.expected}</span>
                </span>
                <span className="meta">{ITEM_TYPE_LABELS[log.item_type]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {progressSummary && (
        <section className="section" aria-labelledby="progreso-title">
          <h2 id="progreso-title">Progreso general</h2>
          <dl className="stats">
            <div>
              <dt>Kanji vistos</dt>
              <dd>
                {progressSummary.kanji.seen} / {progressSummary.kanji.total}
              </dd>
            </div>
            <div>
              <dt>Kanji estables</dt>
              <dd>{progressSummary.kanji.estable}</dd>
            </div>
            <div>
              <dt>Vocabulario visto</dt>
              <dd>
                {progressSummary.vocab.seen} / {progressSummary.vocab.total}
              </dd>
            </div>
            <div>
              <dt>Pendientes de repaso</dt>
              <dd>{progressSummary.dueTotal}</dd>
            </div>
          </dl>
          <p>
            <Link href="/progreso">Ver progreso detallado</Link>
          </p>
        </section>
      )}

      <div className="actions">
        <Link className="btn btn-primary" href="/">
          Volver al inicio
        </Link>
        {progressSummary && progressSummary.dueTotal > 0 && (
          <Link className="btn" href="/jugar?modo=repaso">
            Ir al repaso
          </Link>
        )}
      </div>
    </>
  )
}
