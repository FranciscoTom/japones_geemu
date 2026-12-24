'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { RequireAuth } from '@/components/require-auth'
import { ErrorNotice } from '@/components/ui'
import { fetchAllProgress } from '@/lib/api'
import { CATALOG_UNIVERSE } from '@/lib/catalog'
import { dataErrorMessage } from '@/lib/format'
import { summarizeProgress, type ProgressSummary } from '@/lib/progress'

export default function HomePage() {
  return (
    <RequireAuth>
      <HomeContent />
    </RequireAuth>
  )
}

function HomeContent() {
  const [summary, setSummary] = useState<ProgressSummary | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const rows = await fetchAllProgress()
      setSummary(summarizeProgress(rows, CATALOG_UNIVERSE, Date.now()))
    } catch (caught) {
      setError(dataErrorMessage(caught, 'No se pudo cargar tu progreso.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <>
      <h1>Hoy</h1>

      {loading && !summary ? (
        <p className="muted">Cargando…</p>
      ) : error && !summary ? (
        <ErrorNotice message={error} onRetry={() => void load()} />
      ) : summary ? (
        <>
          <section className="activity" aria-labelledby="repaso-title">
            <h2 id="repaso-title">Repaso</h2>
            {summary.dueTotal > 0 ? (
              <>
                <p>
                  Tienes <strong>{summary.dueTotal}</strong>{' '}
                  {summary.dueTotal === 1 ? 'elemento pendiente' : 'elementos pendientes'} para
                  repasar hoy: {summary.kanji.due} kanji y {summary.vocab.due} palabras.
                </p>
                <p>
                  <Link className="btn btn-primary" href="/jugar?modo=repaso">
                    Empezar repaso
                  </Link>
                </p>
              </>
            ) : (
              <>
                <p>No tienes elementos pendientes para repasar hoy.</p>
                <p className="muted">
                  Te recomendamos aprender kanji nuevos.{' '}
                  {summary.seenTotal > 0
                    ? 'También puedes hacer un repaso libre de lo ya visto.'
                    : 'El repaso libre se abre cuando hayas estudiado algún elemento.'}
                </p>
                <div className="actions">
                  <Link className="btn btn-primary" href="/estudiar">
                    Aprender nuevos
                  </Link>
                  {summary.seenTotal > 0 && (
                    <Link className="btn" href="/jugar?modo=libre">
                      Repaso libre
                    </Link>
                  )}
                </div>
              </>
            )}
          </section>

          <section className="activity" aria-labelledby="nuevos-title">
            <h2 id="nuevos-title">Aprender nuevos</h2>
            {summary.kanji.pending > 0 ? (
              <>
                <p>
                  Quedan <strong>{summary.kanji.pending}</strong> kanji por descubrir. Elige 5 o 10,
                  repasa sus tarjetas y juega con ellos.
                </p>
                <p>
                  <Link className="btn" href="/estudiar">
                    Elegir kanji nuevos
                  </Link>
                </p>
              </>
            ) : (
              <>
                <p>Ya has estudiado los 2,136 kanji Jōyō.</p>
                <p className="muted">
                  Sigue repasando o amplía vocabulario en el repaso libre.
                </p>
                <p>
                  <Link className="btn" href="/jugar?modo=libre">
                    Repaso libre
                  </Link>
                </p>
              </>
            )}
          </section>

          <section className="section" aria-labelledby="progreso-title">
            <h2 id="progreso-title">Progreso general</h2>
            <dl className="stats">
              <div>
                <dt>Kanji vistos</dt>
                <dd>
                  {summary.kanji.seen} / {summary.kanji.total}
                </dd>
              </div>
              <div>
                <dt>Kanji estables</dt>
                <dd>{summary.kanji.estable}</dd>
              </div>
              <div>
                <dt>Vocabulario visto</dt>
                <dd>
                  {summary.vocab.seen} / {summary.vocab.total}
                </dd>
              </div>
              <div>
                <dt>Vocabulario estable</dt>
                <dd>{summary.vocab.estable}</dd>
              </div>
            </dl>
            <p>
              <Link href="/progreso">Ver progreso detallado</Link>
            </p>
          </section>
        </>
      ) : null}
    </>
  )
}
