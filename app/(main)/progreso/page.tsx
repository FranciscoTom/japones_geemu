'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { RequireAuth } from '@/components/require-auth'
import { ErrorNotice } from '@/components/ui'
import { fetchAllProgress, fetchRecentLogs, fetchRecentSessions } from '@/lib/api'
import { CATALOG_UNIVERSE, getKanji, getVocabulary } from '@/lib/catalog'
import { dataErrorMessage, formatDateTime, MODE_LABELS } from '@/lib/format'
import {
  PROGRESS_STATUS_LABELS,
  progressStatus,
  summarizeProgress,
} from '@/lib/progress'
import type { GameSessionRow, ProgressRow, ReviewLogRow } from '@/lib/types'

export default function ProgressPage() {
  return (
    <RequireAuth>
      <ProgressContent />
    </RequireAuth>
  )
}

interface UpcomingItem {
  key: string
  prompt: string
  romaji: string
  due: string
  status: string
}

function ProgressContent() {
  const [rows, setRows] = useState<ProgressRow[] | null>(null)
  const [sessions, setSessions] = useState<GameSessionRow[]>([])
  const [logs, setLogs] = useState<ReviewLogRow[]>([])
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setError('')
    ;(async () => {
      try {
        const [progressRows, recentSessions, recentLogs] = await Promise.all([
          fetchAllProgress(),
          fetchRecentSessions(10, 'completada'),
          fetchRecentLogs(20),
        ])
        if (cancelled) return
        setRows(progressRows)
        setSessions(recentSessions)
        setLogs(recentLogs)
      } catch (caught) {
        if (!cancelled) setError(dataErrorMessage(caught, 'No se pudo cargar tu progreso.'))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [attempt])

  const summary = useMemo(
    () => (rows ? summarizeProgress(rows, CATALOG_UNIVERSE, Date.now()) : null),
    [rows],
  )

  const upcoming = useMemo<UpcomingItem[]>(() => {
    if (!rows) return []
    const items: UpcomingItem[] = []
    for (const row of rows) {
      if (row.item_type !== 'kanji' && row.item_type !== 'vocab') continue
      if (!row.due || row.state === 0) continue
      if (row.item_type === 'kanji') {
        const kanji = getKanji(row.item_id)
        if (!kanji) continue
        items.push({
          key: `kanji:${row.item_id}`,
          prompt: kanji.id,
          romaji: kanji.primary_romaji,
          due: row.due,
          status: PROGRESS_STATUS_LABELS[progressStatus(row)],
        })
      } else {
        const word = getVocabulary(row.item_id)
        if (!word) continue
        items.push({
          key: `vocab:${row.item_id}`,
          prompt: word.id,
          romaji: word.primary_romaji,
          due: row.due,
          status: PROGRESS_STATUS_LABELS[progressStatus(row)],
        })
      }
    }
    items.sort((a, b) => Date.parse(a.due) - Date.parse(b.due))
    return items.slice(0, 10)
  }, [rows])

  if (error) {
    return (
      <>
        <h1>Progreso</h1>
        <ErrorNotice message={error} onRetry={() => setAttempt((value) => value + 1)} />
      </>
    )
  }

  if (!rows || !summary) {
    return (
      <>
        <h1>Progreso</h1>
        <p className="muted">Cargando…</p>
      </>
    )
  }

  return (
    <>
      <h1>Progreso</h1>

      <section aria-labelledby="resumen-title">
        <h2 id="resumen-title">Estado por elemento</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th className="num">Total</th>
                <th className="num">Vistos</th>
                <th className="num">Aprendizaje</th>
                <th className="num">Revisión</th>
                <th className="num">Estables</th>
                <th className="num">Pendientes hoy</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Kanji</td>
                <td className="num">{summary.kanji.total}</td>
                <td className="num">{summary.kanji.seen}</td>
                <td className="num">{summary.kanji.aprendizaje}</td>
                <td className="num">{summary.kanji.revision}</td>
                <td className="num">{summary.kanji.estable}</td>
                <td className="num">{summary.kanji.due}</td>
              </tr>
              <tr>
                <td>Vocabulario</td>
                <td className="num">{summary.vocab.total}</td>
                <td className="num">{summary.vocab.seen}</td>
                <td className="num">{summary.vocab.aprendizaje}</td>
                <td className="num">{summary.vocab.revision}</td>
                <td className="num">{summary.vocab.estable}</td>
                <td className="num">{summary.vocab.due}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted">
          «Estable» significa que el intervalo FSRS programado es de 21 días o más. Kana es un
          módulo independiente: <Link href="/kana">ir a Kana</Link>.
        </p>
      </section>

      <section className="section" aria-labelledby="proximos-title">
        <h2 id="proximos-title">Próximos repasos</h2>
        {upcoming.length === 0 ? (
          <p className="muted">Aún no hay elementos programados.</p>
        ) : (
          <ul className="list">
            {upcoming.map((item) => (
              <li key={item.key}>
                <span>
                  <span className="prompt-ja" lang="ja">
                    {item.prompt}
                  </span>{' '}
                  · {item.romaji}{' '}
                  <span className="pill">{item.status}</span>
                </span>
                <span className="meta">{formatDateTime(item.due)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="partidas-title">
        <h2 id="partidas-title">Últimas partidas</h2>
        {sessions.length === 0 ? (
          <p className="muted">Aún no hay partidas completadas.</p>
        ) : (
          <ul className="list">
            {sessions.map((session) => (
              <li key={session.id}>
                <span>
                  {MODE_LABELS[session.mode]} · {formatDateTime(session.started_at)}
                </span>
                <span className="meta">
                  {session.correct_answers}/{session.total_answers} aciertos ·{' '}
                  {session.elapsed_seconds} s
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="intentos-title">
        <h2 id="intentos-title">Intentos recientes</h2>
        {logs.length === 0 ? (
          <p className="muted">Aún no hay intentos registrados.</p>
        ) : (
          <ul className="list list-stack">
            {logs.map((log) => (
              <li key={log.id}>
                <span>
                  <span lang="ja">{log.prompt}</span> · {log.submitted || '—'}{' '}
                  {log.correct ? (
                    <span className="ok-text">correcto</span>
                  ) : (
                    <span className="bad-text">fallo (era {log.expected})</span>
                  )}
                </span>
                <span className="meta">{formatDateTime(log.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
