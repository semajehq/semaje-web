// Meeting bot helpers for the web UI. Pure functions, no React, no I/O.
// Mirrors packages/schemas/src/meeting-bot.ts (contract v1) in the semaje repo.
// tests/meetingBot.schema-sync.test.js fails if the lists or parseMeetingUrl drift from it.

export const MEETING_BOT_DOCS_URL = 'https://github.com/semajehq/semaje/blob/main/docs/meeting-bot.md'
export const DEFAULT_BOT_NAME = 'semaje notetaker'
export const POLL_INTERVAL_MS = 5000

export const BOT_PROVIDERS = ['zoom', 'meet', 'teams']

export const PROVIDER_LABELS = {
  meet: 'Google Meet',
  teams: 'Microsoft Teams',
  zoom: 'Zoom',
}

/** Every BotRunState, in lifecycle order. */
export const BOT_RUN_STATES = [
  'invited', 'joining', 'lobby', 'joined', 'recording', 'processing', 'complete', 'failed', 'cancelled',
]

export const TERMINAL_STATES = ['complete', 'failed', 'cancelled']

/** States where the bot is (or is about to be) in the meeting. Cancel means "stop and transcribe". */
export const ACTIVE_STATES = ['joining', 'lobby', 'joined', 'recording']

/** Every BotFailureReason. */
export const BOT_FAILURE_REASONS = [
  'invalid_url', 'requires_sign_in', 'denied_entry', 'lobby_timeout', 'meeting_ended', 'provider_blocked',
  'no_audio', 'bot_unavailable', 'bot_crashed', 'upload_failed', 'transcription_failed', 'owner_unavailable',
]

/** Badge text and tone per state. Tone only picks a color; the label always carries the meaning. */
export const STATE_BADGES = {
  invited: { label: 'Invited', tone: 'neutral' },
  joining: { label: 'Joining', tone: 'active' },
  lobby: { label: 'Waiting to be admitted', tone: 'warning' },
  joined: { label: 'In the meeting', tone: 'active' },
  recording: { label: 'Recording', tone: 'active' },
  processing: { label: 'Transcribing', tone: 'active' },
  complete: { label: 'Complete', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}

/** Plain-language text for every failure code. */
export const FAILURE_COPY = {
  invalid_url: 'The link did not open a meeting. Check the link and invite the bot again.',
  requires_sign_in: 'This meeting only lets signed-in people join. Ask the host to allow guests.',
  denied_entry: 'The host or the meeting provider refused to let the bot in.',
  lobby_timeout: 'Nobody admitted the bot in time.',
  meeting_ended: 'The meeting was over before the bot got in.',
  provider_blocked: 'The meeting provider blocked the bot. semaje does not try to get around this.',
  no_audio: 'The recording was silent, so there was nothing to transcribe.',
  bot_unavailable: 'No bot was free to join in time. Try again when the bot is idle.',
  bot_crashed: 'The bot stopped unexpectedly.',
  upload_failed: 'The bot could not send the recording to semaje.',
  transcription_failed: 'The recording arrived but transcription failed. A retry of the job can still finish it.',
  owner_unavailable: 'The person who set up this run is no longer in the workspace, and no admin is left to run it as.',
}

export function stateBadge(state) {
  return STATE_BADGES[state] || { label: state ? String(state) : 'Unknown', tone: 'neutral' }
}

export function failureText(reason) {
  if (!reason) return 'The run failed.'
  return FAILURE_COPY[reason] || `The run failed (${reason}).`
}

export function isTerminal(state) {
  return TERMINAL_STATES.includes(state)
}

/** A transcription_failed run can still recover (failed -> processing) when its job is retried. */
export const RECOVERY_WATCH_MS = 30 * 60 * 1000

/** True while a run can still change: non-terminal, or a recent transcription_failed that may recover. */
export function canStillChange(run, now = Date.now()) {
  if (!run) return false
  if (!isTerminal(run.state)) return true
  if (run.state !== 'failed' || run.failure_reason !== 'transcription_failed') return false
  const at = Date.parse(run.updated_at || run.finished_at || '')
  return Number.isFinite(at) && now - at < RECOVERY_WATCH_MS
}

/** Poll only while the page is visible and at least one run can still change. */
export function shouldPoll(runs, hidden, now = Date.now()) {
  if (hidden) return false
  return Array.isArray(runs) && runs.some(run => canStillChange(run, now))
}

/**
 * Whether the run list poller keeps going. Until one list request has succeeded, or while
 * requests are failing, it keeps retrying (the poller backs off); otherwise shouldPoll decides.
 */
export function listShouldContinue({ everLoaded, failures, runs, hidden, fatal = false, now = Date.now() }) {
  if (hidden || fatal) return false
  if (!everLoaded || failures > 0) return true
  return shouldPoll(runs, false, now)
}

/** 401/403 will not fix themselves by retrying: stop polling and show the error. */
export function isFatalListError(error) {
  return error?.status === 401 || error?.status === 403
}

/**
 * Authorization generation. Every action takes a ticket when it starts; losing access (401/403)
 * revokes all outstanding tickets, so a response that arrives later is discarded instead of
 * putting a meeting back on screen the user may no longer see.
 */
export function createAuthGeneration() {
  let generation = 0
  return {
    ticket: () => generation,
    isCurrent: ticket => ticket === generation,
    revoke: () => { generation += 1 },
  }
}

/**
 * What a failed run action (start/cancel) means for the local list, per the platform routes:
 * - 502 {error, run}: the stop request was recorded but the bot did not confirm; apply body.run.
 * - 404: the run is gone; drop the row.
 * - 409 "Run is already <state>.": our copy is stale; refetch.
 * Returns { runs, refresh }.
 */
export function reconcileActionError(runs, id, error) {
  const status = error?.status
  const bodyRun = error?.body?.run
  if (status === 502 && bodyRun?.id) {
    return { runs: runs.map(run => (run.id === bodyRun.id ? { ...run, ...bodyRun } : run)), refresh: true }
  }
  if (status === 404) return { runs: runs.filter(run => run.id !== id), refresh: true }
  if (status === 409) return { runs, refresh: true }
  return { runs, refresh: false }
}

/** Which buttons a run offers. */
export function runActions(run) {
  const state = run?.state
  return {
    joinNow: state === 'invited',
    // Before admission nothing is recorded, so the platform cancels outright (contract @ 4c46977).
    cancel: state === 'invited' || state === 'joining' || state === 'lobby',
    // Once in the call, cancel means "leave and transcribe what was recorded".
    stop: state === 'joined' || state === 'recording',
    transcript: state === 'complete' && Boolean(run.transcript_id),
  }
}

export function runTitle(run) {
  return run.title || `${PROVIDER_LABELS[run.provider] || 'Meeting'} meeting`
}

/**
 * Screen reader announcements: every state change of the newest run, plus any run that starts
 * waiting in the lobby (someone has to admit it). previous is a Map id -> state, or null on
 * first load (nothing is announced then).
 */
export function announcementsFor(previous, runs) {
  if (!previous) return []
  const messages = []
  runs.forEach((run, index) => {
    const before = previous.get(run.id)
    if (before === run.state) return
    if (index !== 0 && (before === undefined || run.state !== 'lobby')) return
    let message = `${runTitle(run)}: ${stateBadge(run.state).label}.`
    if (run.state === 'lobby') message += ` Admit ${run.bot_name || DEFAULT_BOT_NAME} in your meeting.`
    if (run.state === 'failed') message += ` ${failureText(run.failure_reason)}`
    messages.push(message)
  })
  return messages
}

// ── parseMeetingUrl: JS port of the contract function ──────────────────────
const TEAMS_HOSTS = ['teams.microsoft.com', 'teams.live.com', 'teams.microsoft.us', 'gov.teams.microsoft.us', 'dod.teams.microsoft.us']

/**
 * The only meeting URLs semaje sends a bot to: https, no credentials, no explicit port,
 * exact provider hosts, fully anchored meeting paths. Returns { provider, url } or null.
 */
export function parseMeetingUrl(raw) {
  let u
  try { u = new URL(String(raw ?? '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase()
  const path = u.pathname
  if (host === 'meet.google.com' && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/.test(path)) return { provider: 'meet', url: u.toString() }
  if (TEAMS_HOSTS.includes(host) && (/^\/l\/meetup-join\/[^/]+\/[^/]+\/?$/.test(path) || /^\/meet\/\d{6,20}\/?$/.test(path))) {
    return { provider: 'teams', url: u.toString() }
  }
  const zoomHost = host === 'zoom.us' || /^[a-z0-9-]+\.zoom\.us$/.test(host) || host === 'zoomgov.com' || /^[a-z0-9-]+\.zoomgov\.com$/.test(host)
  if (zoomHost && (/^\/(j|w|s|wc\/join)\/\d{9,12}\/?$/.test(path) || /^\/my\/[A-Za-z0-9._-]{1,64}\/?$/.test(path))) {
    return { provider: 'zoom', url: u.toString() }
  }
  return null
}

// ── Time helpers (Intl only) ──────────────────────────────────────────────

/**
 * Convert an <input type="datetime-local"> value (local wall time, no zone) to an ISO UTC string.
 * '' -> undefined (no start time). Unparseable -> null.
 */
export function localDateTimeToIso(value) {
  if (!value) return undefined
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(value)) return null
  // Without an offset, Date parses this form as local time (ECMA-262 date time string format).
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const RELATIVE_UNITS = [
  ['year', 365 * 86400],
  ['month', 30 * 86400],
  ['week', 7 * 86400],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
]

/** "5 minutes ago", "in 2 hours", "just now". null/invalid -> 'never'. */
export function relativeTime(iso, now = Date.now(), locale = undefined) {
  if (!iso) return 'never'
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return 'never'
  const diffSec = Math.round((then - now) / 1000)
  const abs = Math.abs(diffSec)
  if (abs < 45) return 'just now'
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  for (const [unit, size] of RELATIVE_UNITS) {
    if (abs >= size) return fmt.format(Math.round(diffSec / size), unit)
  }
  return fmt.format(Math.round(diffSec / 60), 'minute')
}

export function formatDateTime(iso, locale = undefined, timeZone = undefined) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date)
}

export function browserTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

export function isValidTimeZone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true } catch { return false }
}

/** IANA zones for the feed select, always including UTC and the given default. */
export function timeZoneOptions(preferred = browserTimeZone()) {
  let zones = []
  try { zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [] } catch { zones = [] }
  const set = new Set(zones)
  set.add('UTC')
  if (preferred && isValidTimeZone(preferred)) set.add(preferred)
  return [...set].sort((a, b) => a.localeCompare(b))
}

/** Client-side check for the ICS address before sending it. The server does the real SSRF checks. */
export function checkIcsUrl(raw) {
  const value = String(raw ?? '').trim()
  if (!value) return 'Paste the calendar address.'
  let u
  try { u = new URL(value.replace(/^webcals?:\/\//i, 'https://')) } catch { return 'That is not a web address.' }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'Use the https address of the calendar.'
  return ''
}

/** Apple and Outlook often hand out webcal:// links. They are the same feed over https. */
export function normalizeIcsUrl(raw) {
  return String(raw ?? '').trim().replace(/^webcals?:\/\//i, 'https://')
}
