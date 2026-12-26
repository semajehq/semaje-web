// semaje platform API client — token custody + library/jobs/share calls.
// The single HTTP client for the web app.
import { UNREACHABLE, UNREACHABLE_MESSAGE, classifyResponse } from './serviceStatus.js'

const ACCESS_KEY = 'semaje_access_token'
const REFRESH_KEY = 'semaje_refresh_token'

export function getAccessToken() { return sessionStorage.getItem(ACCESS_KEY) || '' }
export function getRefreshToken() { return localStorage.getItem(REFRESH_KEY) || '' }

export function setTokens({ accessToken, refreshToken }) {
  if (accessToken) sessionStorage.setItem(ACCESS_KEY, accessToken)
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken)
}

export function clearTokens() {
  sessionStorage.removeItem(ACCESS_KEY)
  localStorage.removeItem(REFRESH_KEY)
}

async function refreshAccess() {
  const refreshToken = getRefreshToken()
  if (!refreshToken) return false
  const res = await fetch('/api/auth/refresh', {
    signal: AbortSignal.timeout(10000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  })
  if (getRefreshToken() !== refreshToken) return false
  if (!res.ok) {
    if ([400, 401, 403].includes(res.status)) clearTokens()
    return false
  }
  const data = await res.json()
  if (getRefreshToken() !== refreshToken) return false
  setTokens({ accessToken: data.accessToken })
  return true
}

/** Authenticated fetch with one automatic refresh-and-retry on 401. */
export async function api(path, opts = {}, retried = false) {
  const headers = { ...(opts.headers || {}) }
  const token = getAccessToken()
  if (token) headers['Authorization'] = `Bearer ${token}`
  let res
  try {
    res = await fetch(path, { ...opts, headers })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    // The browser never reached a server: API down, no network, or CORS/DNS failure.
    throw new ApiError(UNREACHABLE_MESSAGE, { code: UNREACHABLE, cause: error })
  }
  if (res.status === 401 && !retried && getRefreshToken()) {
    if (await refreshAccess()) return api(path, opts, true)
  }
  return res
}

async function json(res) {
  const data = await res.json().catch(() => null)
  if (!res.ok) throw errorFor(res.status, data)
  return data || {}
}

/** ApiError for a non-OK response, with plain wording and a stable code. */
export function errorFor(status, data) {
  const { code, message } = classifyResponse(status, data)
  return new ApiError(message, { status, code, body: data || {} })
}

// The same web image can sit in front of either deployment mode.
export async function platformStatus() {
  const data = await json(await fetch('/api/health', {
    cache: 'no-store', signal: AbortSignal.timeout(10000),
  }))
  if (data.ok !== true || !['single-user', 'local-db', 'oidc'].includes(data.mode)) {
    throw new Error('Invalid workspace configuration')
  }
  const loaded = Object.values(data.stt?.engines || {}).some(engine => engine?.ready)
  return {
    authRequired: data.mode !== 'single-user',
    speech: !data.stt?.reachable ? 'offline' : loaded ? 'ready' : 'loading',
  }
}

// ── Auth ─────────────────────────────────────────────────────
// On sign-in endpoints a 401/403 is the answer ("wrong password", "this sign-in has expired"),
// not a lapsed session, so show the server's own sentence instead of "Your session ended".
export async function authJson(res) {
  const data = await res.json().catch(() => null)
  if (res.ok) return data || {}
  const text = typeof data?.error === 'string' && !/^[a-z][a-z0-9_]*$/.test(data.error) ? data.error : ''
  if ((res.status === 401 || res.status === 403) && text) {
    throw new ApiError(text, { status: res.status, code: res.status === 401 ? 'auth_failed' : 'forbidden', body: data })
  }
  throw errorFor(res.status, data)
}

export async function register(email, password, displayName) {
  const data = await authJson(await fetch('/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName }),
  }))
  setTokens(data)
  return data.user
}

export async function login(email, password) {
  const data = await authJson(await fetch('/api/auth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }))
  setTokens(data)
  return data.user
}

/** Whether this server offers single sign-on (public; no session needed). Never throws. */
export async function getSsoConfig() {
  try {
    const res = await fetch('/api/auth/oidc/config')
    if (!res.ok) return { enabled: false, passwordLogin: true }
    return await res.json()
  } catch { return { enabled: false, passwordLogin: true, unreachable: true } }
}

/** Full-page navigation to the identity provider (the API sets a browser-binding cookie, then redirects). */
export function ssoStartUrl(returnTo = '/') {
  return `/api/auth/oidc/start?return=${encodeURIComponent(returnTo)}`
}

/** Redeem the single-use hand-off code from /login/callback#handoff=… for session tokens. */
export async function exchangeSsoHandoff(handoff) {
  const data = await authJson(await fetch('/api/auth/oidc/exchange', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handoff }),
  }))
  setTokens(data)
  return data.user
}

export async function acceptInvite(token, password, displayName) {
  const data = await authJson(await fetch('/api/auth/invites/accept', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, password, displayName }),
  }))
  setTokens(data)
  return data
}

export async function me() { return json(await api('/api/me', { signal: AbortSignal.timeout(15000) })) }

// ── Library ──────────────────────────────────────────────────
export async function listTranscripts({ q = '', limit = 20, offset = 0 } = {}) {
  const params = new URLSearchParams({ limit, offset })
  if (q) params.set('q', q)
  return (await json(await api(`/api/transcripts?${params}`))).transcripts
}

export async function searchKnowledge(filters = {}) {
  const params = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => {
    if (value != null && value !== '' && (!Array.isArray(value) || value.length)) {
      params.set(key, Array.isArray(value) ? value.join(',') : value)
    }
  })
  return (await json(await api(`/api/search?${params}`))).results
}

export async function listCollections() {
  return (await json(await api('/api/collections'))).collections
}

export async function saveCollection(name, color = '#0f8f83') {
  return (await json(await api('/api/collections', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, color }),
  }))).collection
}

export async function deleteCollection(id) {
  return json(await api(`/api/collections/${id}`, { method: 'DELETE' }))
}

export async function listSavedSearches() {
  return (await json(await api('/api/saved-searches'))).savedSearches
}

export async function saveSearch(name, query) {
  return (await json(await api('/api/saved-searches', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, query }),
  }))).savedSearch
}

export async function deleteSavedSearch(id) {
  return json(await api(`/api/saved-searches/${id}`, { method: 'DELETE' }))
}

export async function askKnowledge(payload) {
  return json(await api('/api/knowledge/ask', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }))
}

export async function indexTranscript(id) {
  return json(await api(`/api/search/index/${id}`, { method: 'POST' }))
}

export async function getTranscript(id) {
  return (await json(await api(`/api/transcripts/${id}`))).transcript
}

export async function saveTranscript(payload) {
  return (await json(await api('/api/transcripts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }))).transcript
}

export async function deleteTranscript(id) {
  return json(await api(`/api/transcripts/${id}`, { method: 'DELETE' }))
}

export async function updateTranscript(id, patch) {
  return (await json(await api(`/api/transcripts/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }))).transcript
}

export async function renameTranscriptSpeaker(id, speaker, name) {
  return (await json(await api(`/api/transcripts/${id}/speakers/${encodeURIComponent(speaker)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  }))).transcript
}

export async function listTranscriptRevisions(id) {
  return (await json(await api(`/api/transcripts/${id}/revisions`))).revisions
}

export async function getTranscriptAudio(id) {
  const res = await api(`/api/transcripts/${id}/audio`)
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.error || 'Source audio unavailable')
  }
  return URL.createObjectURL(await res.blob())
}

export async function listGlossary() {
  return (await json(await api('/api/glossary'))).terms
}

export async function saveGlossaryTerm(term, replacement) {
  return (await json(await api('/api/glossary', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ term, replacement }),
  }))).term
}

export async function removeGlossaryTerm(id) {
  return json(await api(`/api/glossary/${id}`, { method: 'DELETE' }))
}

export async function exportTranscript(id, format) {
  const res = await api(`/api/transcripts/${encodeURIComponent(id)}/export/${encodeURIComponent(format)}`)
  if (!res.ok) await json(res)
  const disposition = res.headers.get('content-disposition') || ''
  const filename = disposition.match(/filename="([\w.-]+)"/i)?.[1] || `transcript.${format}`
  return { filename, blob: await res.blob() }
}

export async function createShare(id, expiresInDays) {
  return (await json(await api(`/api/transcripts/${id}/shares`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(expiresInDays ? { expiresInDays } : {}),
  }))).share
}

export async function getIntegrations() {
  return json(await api('/api/integrations'))
}

export async function createWebhook(payload) {
  return (await json(await api('/api/integrations/webhooks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }))).webhook
}

export async function deleteWebhook(id) {
  return json(await api(`/api/integrations/webhooks/${id}`, { method: 'DELETE' }))
}

export async function deliverTranscript(id, payload) {
  return (await json(await api(`/api/transcripts/${id}/deliver`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }))).delivery
}

export async function createActionItem(id, payload) {
  return json(await api(`/api/transcripts/${id}/actions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }))
}

export async function getShared(token) {
  return (await json(await fetch(`/api/share/${token}`))).transcript
}

// ── Uploads + async jobs (large files) ───────────────────────
export async function uploadAudio(file) {
  const form = new FormData()
  form.append('audio', file)
  return (await json(await api('/api/uploads', { method: 'POST', body: form }))).audioBlob
}

export async function ingestAudio(file, input = {}) {
  const form = new FormData()
  form.append('audio', file)
  for (const [key, value] of Object.entries(input)) {
    if (value == null || value === '') continue
    form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value))
  }
  return json(await api('/api/ingest', { method: 'POST', body: form }))
}

export async function createJob({ audioBlobId, task, options, language, title }) {
  return (await json(await api('/api/jobs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBlobId, task, options, language, title }),
  }))).job
}

export async function getJob(id) {
  return (await json(await api(`/api/jobs/${id}`))).job
}

export async function listJobs(limit = 30) {
  return (await json(await api(`/api/jobs?limit=${limit}`))).jobs
}

export async function retryJob(id) {
  return (await json(await api(`/api/jobs/${id}/retry`, { method: 'POST' }))).job
}

/** Error pollJob throws when the server stays unreachable while it follows a job. Callers add what they know. */
export const LOST_CONNECTION_MESSAGE = 'Lost the connection to the server while following this job.'

/**
 * Poll a job until it ends. A short outage (API restart, proxy hiccup) does not fail the
 * transcription: up to `maxOutages` consecutive unreachable polls are retried with backoff.
 */
export async function pollJob(id, { intervalMs = 2000, onProgress, onOutage, maxOutages = 5, sleep = ms => new Promise(r => setTimeout(r, ms)), fetchJob = getJob } = {}) {
  let outages = 0
  for (;;) {
    let job
    try {
      job = await fetchJob(id)
    } catch (error) {
      if (error?.code !== UNREACHABLE) throw error
      outages += 1
      if (outages > maxOutages) throw new ApiError(LOST_CONNECTION_MESSAGE, { code: 'connection_lost', cause: error })
      onOutage?.(outages)
      await sleep(intervalMs * 2 ** (outages - 1))
      continue
    }
    outages = 0
    onProgress?.(job)
    if (['succeeded', 'failed', 'canceled'].includes(job.status)) return job
    await sleep(intervalMs)
  }
}

// ── API keys ─────────────────────────────────────────────────
// ── Server health (public, no auth) ─────────────────────────
export async function getHealth({ signal } = {}) {
  return json(await api('/api/health', { signal, cache: 'no-store' }))
}

// ── Languages + speech synthesis ────────────────────────────
let languagesCache = null
export async function listLanguages() {
  if (!languagesCache) {
    languagesCache = json(await api('/api/languages')).catch(err => { languagesCache = null; throw err })
  }
  return languagesCache
}

export async function synthesizeSpeech({ text, language, voice, format = 'mp3', speed = 1 }) {
  const res = await api('/api/tts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language, voice, format, speed }),
  })
  if (!res.ok) await json(res)
  return { blob: await res.blob(), voice: res.headers.get('x-semaje-voice'), engine: res.headers.get('x-semaje-engine') }
}

export async function listApiKeys() { return (await json(await api('/api/api-keys'))).apiKeys }
export async function createApiKey(name, scopes = ['transcribe', 'read']) {
  return json(await api('/api/api-keys', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, scopes }),
  }))
}
export async function revokeApiKey(id) {
  return json(await api(`/api/api-keys/${id}`, { method: 'DELETE' }))
}

export async function getSecurityAdmin() {
  return json(await api('/api/admin/security'))
}

export async function getObservability() {
  return json(await api('/api/admin/observability'))
}

export async function createInvite(payload) {
  return json(await api('/api/admin/invites', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }))
}

export async function updateMemberRole(userId, role) {
  return json(await api(`/api/admin/members/${userId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }),
  }))
}

export async function createWorkspace(name) {
  return json(await api('/api/admin/workspaces', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
  }))
}

export async function saveRetentionPolicy(payload) {
  return json(await api('/api/admin/retention', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }))
}

export async function runRetention(dryRun = true) {
  return (await json(await api('/api/admin/retention/run', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dryRun }),
  }))).run
}

// ── Local STT runtime ───────────────────────────────────────
export async function getSttRuntime() {
  return json(await api('/api/admin/stt'))
}

/** Starts the download; progress is on the model's row (model.download). Older speech services answer when it is done. */
export async function downloadSttModel(backend, model) {
  return json(await api('/api/admin/stt/models/download', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ backend, model, wait: false }),
  }))
}

/** use=false stops using a single-language model; its files stay. */
export async function activateSttModel(backend, model, use = true) {
  return json(await api('/api/admin/stt/models/activate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ backend, model, use }),
  }))
}

export async function deleteSttModel(backend, model) {
  return json(await api(`/api/admin/stt/models/${encodeURIComponent(backend)}/${encodeURIComponent(model)}`, {
    method: 'DELETE',
  }))
}

export async function getLlmSettings() {
  return (await json(await api('/api/admin/llm'))).config
}

export async function saveLlmSettings(config) {
  return (await json(await api('/api/admin/llm', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  }))).config
}

export async function getLlmProviders() {
  return (await json(await api('/api/admin/llm/providers'))).providers
}

/** Installed models at a local route. Resolves with { status, models, message } for every outcome the server can name. */
export async function discoverLlmModels(adapter, endpoint) {
  return json(await api('/api/admin/llm/models', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adapter, endpoint }),
  }))
}

export async function testLlmSettings(config) {
  return json(await api('/api/admin/llm/test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ config }),
  }))
}

// ── Meeting bot (contract: semaje services/meeting-bot/contract.md, Public API) ──
/** Error with the HTTP status and the API's error code, for callers that branch on them. */
export class ApiError extends Error {
  constructor(message, { status, code, body, cause } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.body = body
  }
}

/** The API answered 503 meeting_bot_not_configured: SEMAJE_MEETING_BOT_URL is unset. */
export class MeetingBotNotConfiguredError extends ApiError {
  constructor(body) {
    super(body?.message || 'The meeting bot is not set up on this server.', { status: 503, code: 'meeting_bot_not_configured', body })
    this.name = 'MeetingBotNotConfiguredError'
  }
}

export function isMeetingBotNotConfigured(error) {
  return error instanceof MeetingBotNotConfiguredError || error?.code === 'meeting_bot_not_configured'
}

async function botJson(res) {
  if (res.status === 204) return null
  const parsed = await res.json().catch(() => null)
  const data = parsed && typeof parsed === 'object' ? parsed : {}
  if (res.ok) return data
  if (res.status === 503 && data.error === 'meeting_bot_not_configured') throw new MeetingBotNotConfiguredError(data)
  if (!parsed && [502, 503, 504].includes(res.status)) throw errorFor(res.status, null)
  if (data.error === UNREACHABLE) throw errorFor(res.status, data)
  // The platform sends either a machine code ({error: 'meeting_bot_not_configured'}) or a
  // sentence ({error: 'Run is already complete.'}). Only snake_case values count as codes.
  const errorText = typeof data.error === 'string' ? data.error : undefined
  const code = errorText && /^[a-z][a-z0-9_]*$/.test(errorText) ? errorText : undefined
  const message = data.message || errorText || `Server error ${res.status}`
  throw new ApiError(message, { status: res.status, code, body: data })
}

const jsonInit = (method, body) => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

/** Drop undefined/empty optional fields so zod .optional() fields are absent, not "". */
function compact(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ''))
}

const runPath = id => `/api/meeting-bot/runs/${encodeURIComponent(id)}`
const feedPath = id => `/api/calendar-feeds/${encodeURIComponent(id)}`

/** { configured, reachable, googleSignedIn, busy } */
export async function getMeetingBotStatus() {
  return botJson(await api('/api/meeting-bot/status'))
}

/** { runs, botConfigured }, newest first, max 50. */
export async function listMeetingBotRuns() {
  const data = await botJson(await api('/api/meeting-bot/runs'))
  return { runs: data.runs || [], botConfigured: data.botConfigured }
}

/** { run, events } with events oldest first. */
export async function getMeetingBotRun(id) {
  const data = await botJson(await api(runPath(id)))
  return { run: data.run, events: data.events || [] }
}

/** CreateBotRunRequest -> run. Throws MeetingBotNotConfiguredError on 503. */
export async function createMeetingBotRun({ joinUrl, title, startsAt, provider, botName }) {
  const body = compact({ joinUrl, title: title?.trim(), startsAt, provider, botName: botName?.trim() })
  return (await botJson(await api('/api/meeting-bot/runs', jsonInit('POST', body)))).run
}

/** Dispatch now. Idempotent. -> run */
export async function startMeetingBotRun(id) {
  return (await botJson(await api(`${runPath(id)}/start`, { method: 'POST' }))).run
}

/** invited/joining/lobby -> cancelled (nothing recorded); joined/recording -> bot leaves and the recording so far is transcribed. -> run */
export async function cancelMeetingBotRun(id) {
  return (await botJson(await api(`${runPath(id)}/cancel`, { method: 'POST' }))).run
}

// ── Calendar feeds ─────────────────────────────────────────
/** Feeds never include the ICS URL, only host + label. */
export async function listCalendarFeeds() {
  return (await botJson(await api('/api/calendar-feeds'))).feeds || []
}

export async function createCalendarFeed({ label, url, botName, enabled, timezone }) {
  const body = compact({ label: label?.trim(), url: url?.trim(), botName: botName?.trim(), enabled, timezone })
  return (await botJson(await api('/api/calendar-feeds', jsonInit('POST', body)))).feed
}

export async function updateCalendarFeed(id, { label, botName, enabled, timezone }) {
  const body = compact({ label: label?.trim(), botName: botName?.trim(), enabled, timezone })
  return (await botJson(await api(feedPath(id), jsonInit('PATCH', body)))).feed
}

export async function deleteCalendarFeed(id) {
  await botJson(await api(feedPath(id), { method: 'DELETE' }))
}

export async function pollCalendarFeed(id) {
  return (await botJson(await api(`${feedPath(id)}/poll`, { method: 'POST' }))).feed
}
