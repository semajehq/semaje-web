import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Ban, CalendarClock, ChevronDown, ChevronRight, DoorOpen, FileText, PlayCircle, Square, Video } from 'lucide-react'
import { getMeetingBotRun } from '../../utils/apiClient'
import { backoffDelay, createPoller } from '../../utils/poller'
import {
  DEFAULT_BOT_NAME, PROVIDER_LABELS, announcementsFor, canStillChange, isFatalListError, failureText, formatDateTime, runActions, runTitle, stateBadge,
} from '../../utils/meetingBot'
import BotStateBadge from './BotStateBadge'

/**
 * Event timeline. Refetches when the run changes, when the card reports an action attempt
 * (nonce: stop_requested / stop_failed events do not change state or updated_at), and every
 * 5 s while the run can still change. Single-flight via the shared poller.
 */
function RunTimeline({ run, id, nonce }) {
  const [events, setEvents] = useState(null)
  const [error, setError] = useState('')
  const runRef = useRef(run)
  runRef.current = run
  const pollerRef = useRef(null)

  useEffect(() => {
    let alive = true
    let fatal = false
    const poller = createPoller({
      interval: backoffDelay,
      tick: async () => {
        try {
          const data = await getMeetingBotRun(runRef.current.id)
          if (alive) { setEvents(data.events); setError('') }
        } catch (nextError) {
          // 401/403 (session or access gone) and 404 (run gone) will not fix themselves.
          if (isFatalListError(nextError) || nextError?.status === 404) {
            fatal = true
            if (alive) setEvents(null) // do not keep showing events the user can no longer see
          }
          if (alive) setError(nextError.message)
          throw nextError
        }
      },
      shouldContinue: () => !fatal && !(typeof document !== 'undefined' && document.hidden) && canStillChange(runRef.current),
    })
    pollerRef.current = poller
    const onVisibility = () => { if (document.hidden) poller.pause(); else poller.poke() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { alive = false; poller.stop(); document.removeEventListener('visibilitychange', onVisibility) }
  }, [run.id])

  useEffect(() => {
    pollerRef.current?.now()
  }, [run.id, run.state, run.updated_at, nonce])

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
  const [nonce, setNonce] = useState(0)
  const actions = runActions(run)
  const provider = PROVIDER_LABELS[run.provider] || run.provider
  const title = runTitle(run)

  const act = async (kind, fn) => {
    setBusy(kind); setError('')
    try { await fn(run.id) } catch (nextError) { setError(nextError.message) } finally { setBusy(''); setNonce(value => value + 1) }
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
      {open && <RunTimeline run={run} id={timelineId} nonce={nonce} />}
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

export default function BotRunList({ runs, loaded, error, fatal = false, notice = null, onStart, onCancel }) {
  const announcement = useRunAnnouncements(runs)
  const noticeRef = useRef(null)
  const errorRef = useRef(null)
  // Access lost: cards are gone; if focus was in one, put it on the access error.
  useEffect(() => {
    if (fatal && errorRef.current && (!document.activeElement || document.activeElement === document.body)) errorRef.current.focus()
  }, [fatal])
  // A 404 action removes the card holding the focused button: move focus to the notice that explains it.
  useEffect(() => {
    if (notice && noticeRef.current && (!document.activeElement || document.activeElement === document.body)) noticeRef.current.focus()
  }, [notice?.id])
  return (
    <div>
      <div className="sr-only" aria-live="polite" aria-atomic="true">{fatal ? '' : announcement}</div>
      <p ref={noticeRef} tabIndex={-1} role="status" className={notice ? 'text-xs mb-3 muted outline-none' : 'sr-only'}>{notice?.text}</p>
      {error && (
        <p ref={errorRef} tabIndex={-1} role={fatal ? 'alert' : undefined} className="text-xs mb-3 outline-none" style={{ color: 'var(--danger)' }}>
          Could not {loaded ? 'refresh' : 'load'} bot runs: {error}{fatal ? '' : '. Trying again.'}
        </p>
      )}
      {!loaded && !error && <p className="text-sm muted">Loading bot runs...</p>}
      {loaded && !fatal && runs.length === 0 && <p className="text-sm muted">No bot runs yet. Invite the bot to a meeting or add a calendar.</p>}
      {runs.length > 0 && (
        <ul className="grid gap-3">
          {runs.map(run => <RunCard key={run.id} run={run} onStart={onStart} onCancel={onCancel} />)}
        </ul>
      )}
    </div>
  )
}
