import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { CalendarDays, Eye, EyeOff, Plus, RefreshCcw, Trash2 } from 'lucide-react'
import {
  createCalendarFeed, deleteCalendarFeed, isMeetingBotNotConfigured, listCalendarFeeds, pollCalendarFeed, updateCalendarFeed,
} from '../../utils/apiClient'
import {
  DEFAULT_BOT_NAME, browserTimeZone, checkIcsUrl, normalizeIcsUrl, relativeTime, timeZoneOptions,
} from '../../utils/meetingBot'

const inputStyle = { background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }
const inputClass = 'w-full px-3 py-2 rounded-lg text-sm outline-none focus-visible:ring-2'

function upcomingText(count) {
  if (!count) return 'No meetings in the next 24 hours'
  return count === 1 ? '1 meeting in the next 24 hours' : `${count} meetings in the next 24 hours`
}

function FeedRow({ feed, canPoll, onChanged, onRemoved, onRunsChanged, onNotConfigured }) {
  const toggleId = useId()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const act = async (kind, fn) => {
    setBusy(kind); setError('')
    try { await fn() } catch (nextError) {
      if (nextError?.status === 404) { onRemoved(feed.id, 'That calendar was already deleted.'); onRunsChanged?.(); return }
      if (isMeetingBotNotConfigured(nextError)) onNotConfigured?.()
      setError(nextError.message)
    } finally { setBusy('') }
  }

  const toggle = enabled => act('toggle', async () => onChanged(await updateCalendarFeed(feed.id, { enabled })))
  const poll = () => act('poll', async () => { onChanged(await pollCalendarFeed(feed.id)); onRunsChanged?.() })
  const remove = () => {
    if (!window.confirm(`Delete the calendar "${feed.label}"? Meetings from it that the bot has not joined yet are cancelled.`)) return
    act('delete', async () => { await deleteCalendarFeed(feed.id); onRemoved(feed.id); onRunsChanged?.() })
  }

  return (
    <li className="soft-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold truncate">{feed.label}</h3>
          <p className="text-xs muted mt-1 truncate">{feed.host}</p>
        </div>
        <label htmlFor={toggleId} className="toggle-row !text-xs">
          <input id={toggleId} type="checkbox" aria-label={`Enabled for ${feed.label}`} checked={Boolean(feed.enabled)}
            disabled={Boolean(busy)} onChange={event => toggle(event.target.checked)} />
          <span aria-hidden="true">Enabled</span>
        </label>
      </div>
      <dl className="mt-3 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        <div><dt className="inline muted">Time zone: </dt><dd className="inline">{feed.timezone}</dd></div>
        <div><dt className="inline muted">Bot name: </dt><dd className="inline">{feed.bot_name || DEFAULT_BOT_NAME}</dd></div>
        <div>
          <dt className="inline muted">Last checked: </dt>
          <dd className="inline">{feed.last_polled_at ? <time dateTime={feed.last_polled_at}>{relativeTime(feed.last_polled_at)}</time> : 'never'}</dd>
        </div>
        <div><dt className="inline muted">Upcoming: </dt><dd className="inline">{upcomingText(feed.upcoming_count)}</dd></div>
      </dl>
      {feed.last_error && <p className="mt-2 text-xs break-words" style={{ color: 'var(--danger)' }}>Last check failed: {feed.last_error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="secondary-button !px-3 !py-1.5 text-sm" disabled={Boolean(busy) || !canPoll} onClick={poll}
          title={canPoll ? undefined : 'The meeting bot is off on this server.'}>
          <RefreshCcw size={14} aria-hidden="true" /> {busy === 'poll' ? 'Checking...' : 'Poll now'}
        </button>
        <button type="button" className="danger-button !px-3 !py-1.5 text-sm" disabled={Boolean(busy)} onClick={remove} aria-label={`Delete calendar ${feed.label}`}>
          <Trash2 size={14} aria-hidden="true" /> Delete
        </button>
      </div>
      {error && <p className="mt-2 text-xs" role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </li>
  )
}

function AddFeedForm({ onCreated, onNotConfigured }) {
  const ids = { label: useId(), url: useId(), urlHint: useId(), tz: useId(), name: useId(), help: useId() }
  const defaultZone = useMemo(() => browserTimeZone(), [])
  const zones = useMemo(() => timeZoneOptions(defaultZone), [defaultZone])
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  const [showUrl, setShowUrl] = useState(false)
  const [timezone, setTimezone] = useState(defaultZone)
  const [botName, setBotName] = useState('')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const urlError = touched ? checkIcsUrl(url) : ''
  const labelError = touched && !label.trim() ? 'Give the calendar a name.' : ''

  const submit = async event => {
    event.preventDefault()
    setTouched(true)
    setError('')
    if (!label.trim() || checkIcsUrl(url)) return
    setBusy(true)
    try {
      const feed = await createCalendarFeed({
        label: label.trim(), url: normalizeIcsUrl(url), timezone, botName: botName.trim() || undefined, enabled: true,
      })
      // The URL is a secret: drop it from memory as soon as the server has it.
      setLabel(''); setUrl(''); setShowUrl(false); setBotName(''); setTouched(false)
      onCreated(feed)
    } catch (nextError) {
      if (isMeetingBotNotConfigured(nextError)) {
        // This unmounts the form: hand the message to the panel's persistent status region.
        onNotConfigured?.(nextError.message)
        return
      }
      setError(nextError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-3" aria-label="Add a calendar">
      <p id={ids.help} className="text-xs muted">
        Use the secret iCal address. Google Calendar: Settings, your calendar, Integrate calendar, Secret address in iCal format.
        Outlook: Settings, Calendar, Shared calendars, Publish a calendar, ICS link. Apple iCloud: share the calendar as Public Calendar and copy the link.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={ids.label} className="field-label">Name</label>
          <input id={ids.label} className={inputClass} style={inputStyle} maxLength={120} value={label} aria-invalid={Boolean(labelError)}
            aria-describedby={labelError ? `${ids.label}-err` : undefined}
            onChange={event => setLabel(event.target.value)} placeholder="Work calendar" />
          {labelError && <p id={`${ids.label}-err`} className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>{labelError}</p>}
        </div>
        <div>
          <label htmlFor={ids.url} className="field-label">Secret iCal address</label>
          <div className="flex gap-2">
            <input
              id={ids.url}
              className={inputClass}
              style={inputStyle}
              type={showUrl ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={url}
              aria-invalid={Boolean(urlError)}
              aria-describedby={`${ids.urlHint} ${ids.help}`}
              onChange={event => setUrl(event.target.value)}
              onBlur={() => setTouched(true)}
              placeholder="https://calendar.google.com/calendar/ical/..."
            />
            <button type="button" className="secondary-button !px-2" aria-pressed={showUrl} aria-label={showUrl ? 'Hide address' : 'Show address'}
              onClick={() => setShowUrl(value => !value)}>
              {showUrl ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
            </button>
          </div>
          <p id={ids.urlHint} className="mt-1.5 text-xs" style={{ color: urlError ? 'var(--danger)' : 'var(--muted)' }}>
            {urlError || 'Stored encrypted. semaje never shows it again.'}
          </p>
        </div>
        <div>
          <label htmlFor={ids.tz} className="field-label">Time zone</label>
          <select id={ids.tz} className={inputClass} style={inputStyle} value={timezone} onChange={event => setTimezone(event.target.value)}
            aria-describedby={`${ids.tz}-hint`}>
            {zones.map(zone => <option key={zone} value={zone}>{zone}</option>)}
          </select>
          <p id={`${ids.tz}-hint`} className="mt-1.5 text-xs muted">Used for events that have no time zone of their own.</p>
        </div>
        <div>
          <label htmlFor={ids.name} className="field-label">Bot name (optional)</label>
          <input id={ids.name} className={inputClass} style={inputStyle} maxLength={64} value={botName}
            onChange={event => setBotName(event.target.value)} placeholder={DEFAULT_BOT_NAME} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="primary-button" disabled={busy}>
          <Plus size={15} aria-hidden="true" /> {busy ? 'Adding...' : 'Add calendar'}
        </button>
        {error && <p className="text-xs" role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      </div>
    </form>
  )
}

/**
 * canAdd=false (bot not configured): no add form and no Poll now, but enable/disable and delete
 * still work so old feeds can be managed. A 503 from create or poll calls onNotConfigured so the
 * page switches to that mode.
 */
export default function CalendarFeedsPanel({ canAdd = true, onRunsChanged, onNotConfigured }) {
  const [feeds, setFeeds] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState({ id: 0, text: '' })
  const noticeRef = useRef(null)
  // When a removed row held focus, focus lands on body: move it to the notice that explains why.
  useEffect(() => {
    if (notice.id && noticeRef.current && (!document.activeElement || document.activeElement === document.body)) noticeRef.current.focus()
  }, [notice.id])

  useEffect(() => {
    let alive = true
    listCalendarFeeds()
      .then(next => { if (alive) setFeeds(next) })
      .catch(nextError => { if (alive) { setFeeds([]); setError(nextError.message) } })
    return () => { alive = false }
  }, [])

  const replace = feed => setFeeds(current => (current || []).map(item => (item.id === feed.id ? feed : item)))
  const say = text => setNotice(current => ({ id: current.id + 1, text }))
  const formNotConfigured = message => {
    say(`Calendar not added. ${message}`)
    onNotConfigured?.()
  }
  const removed = (id, message = 'Calendar deleted.') => {
    const feed = (feeds || []).find(item => item.id === id)
    setFeeds(current => (current || []).filter(item => item.id !== id))
    say(feed && message !== 'Calendar deleted.' ? `"${feed.label}" was already deleted.` : message)
  }
  const created = feed => {
    setFeeds(current => [feed, ...(current || []).filter(item => item.id !== feed.id)])
    say(feed.last_error ? `Calendar added, but the first check failed: ${feed.last_error}` : 'Calendar added and checked.')
    onRunsChanged?.()
  }

  if (!canAdd && feeds !== null && feeds.length === 0 && !error && !notice.text) return null

  return (
    <section className="app-panel p-5 reveal-in" aria-labelledby="calendar-feeds-heading">
      <div className="flex items-center gap-2">
        <CalendarDays size={17} style={{ color: 'var(--accent)' }} aria-hidden="true" />
        <h2 id="calendar-feeds-heading" className="font-semibold">Calendars</h2>
      </div>
      <p className="mt-1 text-xs muted">semaje checks each calendar every 5 minutes and invites the bot to meetings with a Meet, Teams, or Zoom link.</p>
      {error && <p className="mt-3 text-xs" style={{ color: 'var(--danger)' }}>Could not load calendars: {error}</p>}
      <p ref={noticeRef} tabIndex={-1} className="mt-2 text-xs outline-none" aria-live="polite" style={{ color: 'var(--text)' }}>{notice.text}</p>
      {canAdd && <div className="mt-3"><AddFeedForm onCreated={created} onNotConfigured={formNotConfigured} /></div>}
      {!canAdd && <p className="mt-3 text-xs muted">The meeting bot is off, so calendars are not checked. You can still turn them off or delete them.</p>}
      {feeds === null && <p className="mt-4 text-sm muted">Loading calendars...</p>}
      {feeds?.length > 0 && (
        <ul className="mt-4 grid gap-3">
          {feeds.map(feed => <FeedRow key={feed.id} feed={feed} canPoll={canAdd} onChanged={replace} onRemoved={removed} onRunsChanged={onRunsChanged} onNotConfigured={onNotConfigured} />)}
        </ul>
      )}
    </section>
  )
}
