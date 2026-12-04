import { useId, useState } from 'react'
import { AlertTriangle, Bot, CheckCircle2, ExternalLink } from 'lucide-react'
import {
  DEFAULT_BOT_NAME, MEETING_BOT_DOCS_URL, PROVIDER_LABELS, localDateTimeToIso, parseMeetingUrl,
} from '../../utils/meetingBot'

const inputStyle = { background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }
const inputClass = 'w-full px-3 py-2 rounded-lg text-sm outline-none focus-visible:ring-2'

export function BotNotConfigured() {
  return (
    <div className="mt-3 text-xs muted grid gap-2" data-testid="bot-not-configured">
      <p>The meeting bot is off on this server.</p>
      <p>
        To turn it on, start compose with <code>--profile meeting-bot</code> and set{' '}
        <code>SEMAJE_MEETING_BOT_URL</code> and <code>SEMAJE_MEETING_BOT_SECRET</code> for the API.
      </p>
      <a className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--accent)' }} href={MEETING_BOT_DOCS_URL} target="_blank" rel="noreferrer">
        Meeting bot setup guide <ExternalLink size={12} aria-hidden="true" />
      </a>
    </div>
  )
}

/** Status notes shown above the form when the bot is set up but not ready. */
export function BotStatusNotes({ status, statusError }) {
  if (statusError) return <p className="mt-3 text-xs" style={{ color: 'var(--danger)' }}>Could not read the bot status: {statusError}</p>
  if (!status) return null
  return (
    <>
      {status.reachable === false && (
        <p className="mt-3 text-xs flex gap-1.5" style={{ color: 'var(--danger)' }}>
          <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
          semaje cannot reach the bot service right now. New runs wait for it and fail if it stays down.
        </p>
      )}
      {status.reachable !== false && status.busy && (
        <p className="mt-3 text-xs muted">The bot is in another meeting. New runs wait until it is free.</p>
      )}
    </>
  )
}

export default function BotInviteForm({ status, onCreate }) {
  const ids = { url: useId(), urlHint: useId(), title: useId(), start: useId(), name: useId(), notes: useId() }
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [start, setStart] = useState('')
  const [botName, setBotName] = useState('')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const parsed = url.trim() ? parseMeetingUrl(url) : null
  const urlInvalid = touched && url.trim() !== '' && !parsed
  const startsAt = localDateTimeToIso(start)
  const startInvalid = start !== '' && startsAt === null

  const submit = async event => {
    event.preventDefault()
    setTouched(true)
    setError('')
    setMessage('')
    if (!parsed || startInvalid) return
    setBusy(true)
    try {
      const run = await onCreate({
        joinUrl: parsed.url,
        provider: parsed.provider,
        title: title.trim() || undefined,
        startsAt: startsAt || undefined,
        botName: botName.trim() || undefined,
      })
      setUrl(''); setTitle(''); setStart(''); setBotName(''); setTouched(false)
      setMessage(run?.starts_at && new Date(run.starts_at).getTime() > Date.now() + 60_000
        ? 'Bot invited. It joins a minute before the start time.'
        : 'Bot invited. It is on its way to the meeting.')
    } catch (nextError) {
      setError(nextError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4 grid gap-3" aria-label="Invite the meeting bot">
      <div>
        <label htmlFor={ids.url} className="field-label">Meeting link</label>
        <input
          id={ids.url}
          className={inputClass}
          style={{ ...inputStyle, ...(urlInvalid ? { borderColor: 'var(--danger)' } : null) }}
          type="url"
          inputMode="url"
          autoComplete="off"
          required
          placeholder="https://meet.google.com/abc-defg-hij"
          value={url}
          aria-invalid={urlInvalid}
          aria-describedby={`${ids.urlHint} ${ids.notes}`}
          onChange={event => setUrl(event.target.value)}
          onBlur={() => setTouched(true)}
        />
        <p id={ids.urlHint} className="mt-1.5 text-xs" aria-live="polite" style={{ color: urlInvalid ? 'var(--danger)' : 'var(--muted)' }}>
          {parsed
            ? <span className="inline-flex items-center gap-1"><CheckCircle2 size={12} aria-hidden="true" /> {PROVIDER_LABELS[parsed.provider]} link</span>
            : urlInvalid
              ? 'Use a Google Meet, Microsoft Teams, or Zoom meeting link (https).'
              : 'Google Meet, Microsoft Teams, or Zoom.'}
        </p>
        <div id={ids.notes}>
          {parsed?.provider === 'zoom' && (
            <p className="mt-1.5 text-xs muted">Zoom support is experimental. Zoom often shows bots a check the bot will not solve.</p>
          )}
          {parsed?.provider === 'meet' && status?.googleSignedIn === false && (
            <p className="mt-1.5 text-xs muted">The bot is not signed in to Google, so most Meet meetings will refuse it as a guest.</p>
          )}
        </div>
      </div>

      <div>
        <label htmlFor={ids.title} className="field-label">Title (optional)</label>
        <input id={ids.title} className={inputClass} style={inputStyle} maxLength={300} value={title} onChange={event => setTitle(event.target.value)} placeholder="Weekly sync" />
      </div>

      <div>
        <label htmlFor={ids.start} className="field-label">Start time (optional)</label>
        <input
          id={ids.start}
          className={inputClass}
          style={inputStyle}
          type="datetime-local"
          value={start}
          aria-invalid={startInvalid}
          aria-describedby={`${ids.start}-hint`}
          onChange={event => setStart(event.target.value)}
        />
        <p id={`${ids.start}-hint`} className="mt-1.5 text-xs" style={{ color: startInvalid ? 'var(--danger)' : 'var(--muted)' }}>
          {startInvalid ? 'Pick a valid date and time.' : 'Leave empty to join now. Your local time.'}
        </p>
      </div>

      <div>
        <label htmlFor={ids.name} className="field-label">Bot name (optional)</label>
        <input id={ids.name} className={inputClass} style={inputStyle} maxLength={64} value={botName} onChange={event => setBotName(event.target.value)} placeholder={DEFAULT_BOT_NAME} />
      </div>

      <button className="primary-button w-full" type="submit" disabled={!url.trim() || busy}>
        <Bot size={16} aria-hidden="true" /> {busy ? 'Inviting...' : 'Invite bot'}
      </button>
      <div aria-live="polite">
        {message && <p className="text-xs" style={{ color: 'var(--success)' }}>{message}</p>}
        {error && <p className="text-xs" style={{ color: 'var(--danger)' }}>{error}</p>}
      </div>
    </form>
  )
}
