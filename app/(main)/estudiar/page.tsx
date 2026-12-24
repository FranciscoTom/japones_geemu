'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { RequireAuth } from '@/components/require-auth'
import { ErrorNotice } from '@/components/ui'
import { fetchAllProgress } from '@/lib/api'
import { ALL_KANJI, examplesForKanji } from '@/lib/catalog'
import { dataErrorMessage } from '@/lib/format'
import { speakJapanese, speakableReading } from '@/lib/speech'
import {
  DEFAULT_STUDY_COUNT,
  STUDY_COUNTS,
  pickNewKanji,
  type StudyCount,
} from '@/lib/study'
import type { KanjiEntry, ProgressRow } from '@/lib/types'

export default function StudyPage() {
  return (
    <RequireAuth>
      <StudyContent />
    </RequireAuth>
  )
}

function StudyContent() {
  const [rows, setRows] = useState<ProgressRow[] | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [count, setCount] = useState<StudyCount>(DEFAULT_STUDY_COUNT)
  const [step, setStep] = useState<'choose' | 'cards'>('choose')

  useEffect(() => {
    let cancelled = false
    setError('')
    fetchAllProgress()
      .then((result) => {
        if (!cancelled) setRows(result)
      })
      .catch((caught) => {
        if (!cancelled) setError(dataErrorMessage(caught, 'No se pudo cargar tu progreso.'))
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const picked = useMemo(
    () => (rows ? pickNewKanji(ALL_KANJI, rows, count) : []),
    [rows, count],
  )
  const unseenCount = rows
    ? ALL_KANJI.reduce(
        (total, kanji) =>
          rows.some((row) => row.item_type === 'kanji' && row.item_id === kanji.id)
            ? total
            : total + 1,
        0,
      )
    : 0

  if (error) {
    return (
      <>
        <h1>Aprender nuevos</h1>
        <ErrorNotice
          message={error}
          onRetry={() => {
            setRows(null)
            setAttempt((value) => value + 1)
          }}
        />
      </>
    )
  }

  if (!rows) {
    return (
      <>
        <h1>Aprender nuevos</h1>
        <p className="muted">Cargando…</p>
      </>
    )
  }

  if (unseenCount === 0) {
    return (
      <>
        <h1>Aprender nuevos</h1>
        <p>Ya has estudiado los 2,136 kanji Jōyō. No quedan kanji nuevos por descubrir.</p>
        <p className="muted">Puedes repasar lo aprendido desde Inicio.</p>
        <p>
          <Link className="btn" href="/">
            Volver al inicio
          </Link>
        </p>
      </>
    )
  }

  if (step === 'cards') {
    return (
      <>
        <h1>Kanji nuevos ({picked.length})</h1>
        <p className="muted">
          Lee todas las tarjetas con calma antes de empezar. En el juego responderás en romaji.
        </p>
        <div className="study-list">
          {picked.map((kanji) => (
            <StudyCard key={kanji.id} kanji={kanji} />
          ))}
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setStep('choose')}>
            Cambiar cantidad
          </button>
          <Link
            className="btn btn-primary"
            href={`/jugar?modo=nuevos&items=${encodeURIComponent(picked.map((kanji) => kanji.id).join(','))}`}
          >
            Empezar juego
          </Link>
        </div>
      </>
    )
  }

  return (
    <>
      <h1>Aprender nuevos</h1>
      <p>
        Elige cuántos kanji nuevos quieres estudiar. Primero verás todas sus tarjetas juntas; después
        jugarás 60 segundos con ellos.
      </p>
      <fieldset className="choice">
        <legend>Cantidad</legend>
        <div className="choice-options">
          {STUDY_COUNTS.map((option) => (
            <label key={option} className={count === option ? 'checked' : undefined}>
              <input
                type="radio"
                name="study-count"
                value={option}
                checked={count === option}
                onChange={() => setCount(option)}
              />
              {option} kanji
            </label>
          ))}
        </div>
      </fieldset>
      <p className="muted">
        Quedan {unseenCount} kanji por descubrir.{' '}
        {picked.length < count
          ? `Solo hay ${picked.length} disponibles; estudiaremos esos.`
          : 'Se eligen por nivel JLPT y frecuencia de uso.'}
      </p>
      <p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={picked.length === 0}
          onClick={() => setStep('cards')}
        >
          Ver tarjetas
        </button>
      </p>
    </>
  )
}

function StudyCard({ kanji }: { kanji: KanjiEntry }) {
  const examples = examplesForKanji(kanji.id)
  return (
    <article className="study-card">
      <div className="study-head">
        <div className="study-kanji" lang="ja">
          {kanji.id}
        </div>
        <button
          type="button"
          className="speak"
          onClick={() => speakJapanese(speakableReading(kanji.primary_reading))}
          aria-label={`Escuchar la lectura de ${kanji.id}`}
          title="Escuchar pronunciación"
        >
          🔊
        </button>
      </div>
      <p className="primary-romaji">{kanji.primary_romaji}</p>
      {kanji.secondary_romaji.length > 0 && (
        <p className="secondary-romaji">
          Otras lecturas: {kanji.secondary_romaji.join(' · ')}
        </p>
      )}
      <p className="meaning">{kanji.meanings_es.join('; ')}</p>
      {examples.length > 0 && (
        <ul className="examples">
          {examples.map((word) => (
            <li key={word.id}>
              <span lang="ja">{word.id}</span>{' '}
              <span className="muted">({word.reading_kana})</span> · {word.primary_romaji} —{' '}
              {word.meanings_es.join('; ')}
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
