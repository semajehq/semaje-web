import { useContext } from 'react'
import { AlertCircle, Info, LoaderCircle, RefreshCw, WifiOff } from 'lucide-react'
import { AppContext } from '../../context/AppContext'
import { isUnreachable } from '../../utils/serviceStatus'

/** Polite progress message. Announced to screen readers without stealing focus. */
export function Loading({ label = 'Loading…', className = '' }) {
  return (
    <div className={`state-loading ${className}`} role="status" aria-live="polite">
      <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

/**
 * Something failed. Says what, and offers the one action that helps.
 * When the cause is "server unreachable", the page-level banner already explains it and
 * owns the retry (and keeps polling), so this shows one short line and no second button.
 * Screens reload on their own when the server comes back.
 */
export function ErrorState({ error, what, onRetry, compact = false }) {
  const offline = isUnreachable(error)
  const message = offline ? `${what ? `${what} can't load` : "This can't load"} while the server is offline.` : (error?.message || String(error || 'Something went wrong.'))
  return (
    <div className={`state-card tone-error ${compact ? 'is-compact' : ''}`} role="alert">
      {offline ? <WifiOff size={18} aria-hidden="true" /> : <AlertCircle size={18} aria-hidden="true" />}
      <div className="state-copy">
        {!offline && what && <strong>{what} didn't load</strong>}
        <p>{message}</p>
      </div>
      {onRetry && !offline && (
        <button type="button" className="quiet-button" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" /> Try again
        </button>
      )}
    </div>
  )
}

/** Nothing here yet. Only render this after a successful load. */
export function EmptyState({ icon: Icon = Info, title, children, action }) {
  return (
    <div className="state-empty">
      <Icon size={22} aria-hidden="true" />
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

/** App-wide banner for an unreachable server or a stopped speech engine. */
export function ServerNotice() {
  const { server } = useContext(AppContext)
  if (server.state === 'offline') {
    return (
      <div className="server-notice tone-error" role="alert">
        <WifiOff size={18} aria-hidden="true" />
        <div className="state-copy">
          <strong>Can't reach the Semaje server</strong>
          <p>This page can't load or save anything until the server answers. Check that it is running; Semaje keeps checking on its own.</p>
          {server.hint && <p className="notice-hint">{server.hint}</p>}
        </div>
        <button type="button" className="quiet-button" onClick={server.recheck}>
          <RefreshCw size={14} aria-hidden="true" /> Try again
        </button>
      </div>
    )
  }
  if (server.state === 'speech-offline') {
    return (
      <div className="server-notice tone-warning" role="status">
        <AlertCircle size={18} aria-hidden="true" />
        <div className="state-copy">
          <strong>{server.label}</strong>
          <p>{server.detail}</p>
        </div>
        <button type="button" className="quiet-button" onClick={server.recheck}>
          <RefreshCw size={14} aria-hidden="true" /> Check again
        </button>
      </div>
    )
  }
  return null
}
