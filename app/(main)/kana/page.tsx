'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { RequireAuth } from '@/components/require-auth'
import { fetchAllProgress } from '@/lib/api'
import { kanaForScript } from '@/lib/catalog'
import { KANA_GROUP_LABELS, KANA_SCRIPT_LABELS } from '@/lib/format'
import { summarizeKana } from '@/lib/progress'
import type { KanaFilter, KanaScript, ProgressRow } from '@/lib/types'

const GROUPS: readonly KanaFilter[] = ['seion', 'dakuten', 'handakuten', 'yoon']

export default function KanaPage() {
  return (
    <RequireAuth>
      <KanaContent />
    </RequireAuth>
  )
}

function KanaContent() {
  const [script, setScript] = useState<KanaScript>('hiragana')
  const [rows, setRows] = useState<ProgressRow[] | null>(null)
  const [progressNote, setProgressNote] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchAllProgress()
      .then((result) => {
        if (!cancelled) setRows(result)
      })
      .catch(() => {
        if (!cancelled) setProgressNote('No se pudo cargar tu progreso de kana; puedes practicar igualmente.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const entries = kanaForScript(script)
  const summary = summarizeKana(rows ?? [], script, entries.length, Date.now())

  return (
    <>
      <h1>Kana</h1>
      <p>
        Módulo independiente de hiragana y katakana. Su progreso no se mezcla con el repaso de kanji
        y vocabulario.
      </p>

      <div className="segmented" role="group" aria-label="Elegir escritura">
        {(['hiragana', 'katakana'] as const).map((option) => (
          <button
            key={option}
            type="button"
            className={script === option ? 'btn btn-primary' : 'btn'}
            aria-pressed={script === option}
            onClick={() => setScript(option)}
          >
            {KANA_SCRIPT_LABELS[option]}
          </button>
        ))}
      </div>

      <p className="muted">
        {KANA_SCRIPT_LABELS[script]}: {summary.seen} / {summary.total} vistos · {summary.estable}{' '}
        estables · {summary.due} pendientes de repaso hoy
      </p>
      {progressNote && <p className="muted">{progressNote}</p>}

      <section className="section" aria-labelledby="practicar-title">
        <h2 id="practicar-title">Practicar {KANA_SCRIPT_LABELS[script]}</h2>
        <p className="muted">
          Juego de 60 segundos: responde cada kana en romaji. Los aciertos suman 5 s y los fallos
          restan 3 s.
        </p>
        <div className="kana-practice">
          <Link
            className="btn btn-primary"
            href={`/jugar?modo=kana&script=${script}&grupo=todos`}
          >
            Todos ({entries.length})
          </Link>
          {GROUPS.map((group) => (
            <Link
              key={group}
              className="btn"
              href={`/jugar?modo=kana&script=${script}&grupo=${group}`}
            >
              {KANA_GROUP_LABELS[group]} ({kanaForScript(script, group).length})
            </Link>
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="tabla-title">
        <h2 id="tabla-title">Tabla de {KANA_SCRIPT_LABELS[script]}</h2>
        {GROUPS.map((group) => {
          const list = entries.filter((entry) => entry.kana_group === group)
          if (list.length === 0) return null
          return (
            <div key={group} className="kana-group">
              <h3>{KANA_GROUP_LABELS[group]}</h3>
              <div className="kana-grid">
                {list.map((entry) => (
                  <div key={entry.id} className="kana-cell">
                    <div className="kana-char" lang="ja">
                      {entry.kana}
                    </div>
                    <div className="kana-romaji">{entry.romaji}</div>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </section>
    </>
  )
}
