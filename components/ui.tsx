import type { ReactNode } from 'react'

/** Small presentational helpers; deliberately plain (no animation, no icons). */

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'error' | 'ok'
  children: ReactNode
}) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      {children}
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="notice notice-error" role="alert">
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          Reintentar
        </button>
      )}
    </div>
  )
}
