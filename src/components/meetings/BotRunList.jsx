import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Ban, CalendarClock, ChevronDown, ChevronRight, DoorOpen, FileText, PlayCircle, Square, Video } from 'lucide-react'
import { getMeetingBotRun } from '../../utils/apiClient'
import {
  DEFAULT_BOT_NAME, PROVIDER_LABELS, announcementsFor, failureText, formatDateTime, runActions, runTitle, stateBadge,
} from '../../utils/meetingBot'
import BotStateBadge from './BotStateBadge'

function RunTimeline({ run, id }) {
  const [events, setEvents] = useState(null)
  const [error, setError] = useState('')

  // Refetch only when the run itself changed, not on every poll.
  useEffect(() => {
    let alive = true
    getMeetingBotRun(run.id)
      .then(data => { if (alive) { setEvents(data.events); setError('') } })
      .catch(nextError => { if (alive) setError(nextError.message) })
    return () => { alive = false }
  }, [run.id, run.state, run.updated_at])

  return (
    <div id={id} className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
      {error && <p className="text-xs" style={{ color: 'var(--danger)' }}>Could not load the timeline: {error}</p>}
      {!error && events === null && <p className="text-xs muted">Loading timeline...</p>}
      {events?.length === 0 && <p className="text-xs muted">No events yet.</p>}
      {events?.length > 0 && (
        <ol className="grid gap-2" aria-label={`Timeline for ${runTitle(run)}`}>
          {events.map((event, index) => (
            <li key={`${event.at}-${index}`} className="bot-event">
              <div className="flex flex-wrap items-center gap-2">
                <BotStateBadge state={event.state} />
                <time className="text-xs muted" dateTime={event.at}>{formatDateTime(event.at)}</time>
                {event.step && <code className="text-xs muted">{event.step}</code>}
              </div>
              {event.reason && <p className="text-xs mt-1">{failureText(event.reason)}</p>}
              {event.detail && <p className="text-xs muted mt-1 break-words">{event.detail}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function RunCard({ run, onStart, onCancel }) {
  const timelineId = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const actions = runActions(run)
  const provider = PROVIDER_LABELS[run.provider] || run.provider
  const title = runTitle(run)

  const act = async (kind, fn) => {
    setBusy(kind); setError('')
    try { await fn(run.id) } catch (nextError) { setError(nextError.message) } finally { setBusy('') }
  }

  return (
    <li className="soft-panel p-4 reveal-in" aria-label={`${title}, ${stateBadge(run.state).label}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs muted">
            <Video size={14} aria-hidden="true" /> <span>{provider}</span>
          </div>
          <h3 className="mt-1 font-semibold truncate">{title}</h3>
          <p className="mt-1 text-xs muted flex items-center gap-1">
            <CalendarClock size={12} aria-hidden="true" />
            {run.starts_at
              ? <>Starts <time dateTime={run.starts_at}>{formatDateTime(run.starts_at)}</time></>
              : <>Added <time dateTime={run.created_at}>{formatDateTime(run.created_at)}</time></>}
            {run.feed_id && <span> · from calendar</span>}
          </p>
        </div>
        <BotStateBadge state={run.state} />
      </div>

      {run.state === 'lobby' && (
        <div className="bot-lobby-hint mt-3">
          <DoorOpen size={18} aria-hidden="true" />
          <span>Admit &lsquo;{run.bot_name || DEFAULT_BOT_NAME}&rsquo; in your meeting</span>
        </div>
      )}

      {run.state === 'failed' && (
        <p className="mt-3 text-sm" style={{ color: 'var(--danger)' }}>{failureText(run.failure_reason)}</p>
      )}
      {run.state === 'processing' && <p className="mt-3 text-xs muted">The recording is in. The transcript shows up here when it is ready.</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {actions.joinNow && (
          <button type="button" className="secondary-button !px-3 !py-1.5 text-sm" disabled={Boolean(busy)} onClick={() => act('start', onStart)}>
            <PlayCircle size={14} aria-hidden="true" /> {busy === 'start' ? 'Starting...' : 'Join now'}
          </button>
        )}
        {actions.cancel && (
          <button type="button" className="secondary-button !px-3 !py-1.5 text-sm" disabled={Boolean(busy)} onClick={() => act('cancel', onCancel)}>
            <Ban size={14} aria-hidden="true" /> {busy === 'cancel' ? 'Cancelling...' : 'Cancel'}
          </button>
        )}
        {actions.stop && (
          <button type="button" className="secondary-button !px-3 !py-1.5 text-sm" disabled={Boolean(busy)} onClick={() => act('stop', onCancel)}>
            <Square size={14} aria-hidden="true" /> {busy === 'stop' ? 'Stopping...' : 'Stop & transcribe'}
          </button>
        )}
        {actions.transcript && (
          <Link className="primary-button !px-3 !py-1.5 text-sm" to={`/t/${run.transcript_id}`}>
            <FileText size={14} aria-hidden="true" /> Open transcript
          </Link>
        )}
        <button
          type="button"
          className="secondary-button !px-3 !py-1.5 text-sm ml-auto"
          aria-expanded={open}
          aria-controls={open ? timelineId : undefined}
          onClick={() => setOpen(value => !value)}
        >
          {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />} Timeline
        </button>
      </div>
      {error && <p className="mt-2 text-xs" role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      {open && <RunTimeline run={run} id={timelineId} />}
    </li>
  )
}

function useRunAnnouncements(runs) {
  const [text, setText] = useState('')
  const previous = useRef(null)
  const key = runs.map(run => `${run.id}:${run.state}`).join(',')
  useEffect(() => {
    const messages = announcementsFor(previous.current, runs)
    previous.current = new Map(runs.map(run => [run.id, run.state]))
    if (messages.length) setText(messages.join(' '))
  }, [key])
  return text
}

export default function BotRunList({ runs, loaded, error, onStart, onCancel }) {
  const announcement = useRunAnnouncements(runs)
  return (
    <div>
      <div className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</div>
      {error && <p className="text-xs mb-3" style={{ color: 'var(--danger)' }}>Could not refresh bot runs: {error}</p>}
      {!loaded && <p className="text-sm muted">Loading bot runs...</p>}
      {loaded && runs.length === 0 && <p className="text-sm muted">No bot runs yet. Invite the bot to a meeting or add a calendar.</p>}
      {runs.length > 0 && (
        <ul className="grid gap-3">
          {runs.map(run => <RunCard key={run.id} run={run} onStart={onStart} onCancel={onCancel} />)}
        </ul>
      )}
    </div>
  )
}
