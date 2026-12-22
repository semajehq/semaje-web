// What the app can honestly say about the server, the speech engines and the
// language list. Pure functions: no fetch, no React, so the wording is tested.

export const UNREACHABLE = 'api_unreachable'

/** Message every screen shows when the browser cannot reach the semaje API. */
export const UNREACHABLE_MESSAGE = "Can't reach the Semaje server."

/**
 * True when a failed request never got an answer from the semaje API:
 * the browser could not connect, or a proxy in front of it (Vite, nginx)
 * answered 502/504 because the API is down.
 */
export function isUnreachable(error) {
  return error?.code === UNREACHABLE
}

/**
 * Classify a non-OK response. `data` is the parsed JSON body or null.
 * A 502/504 without a semaje error body, or 503 without one, came from a proxy,
 * not from the API, so the API itself is unreachable.
 */
export function classifyResponse(status, data) {
  const hasApiError = data && typeof data === 'object' && typeof data.error === 'string'
  if (hasApiError && data.error === UNREACHABLE) return { code: UNREACHABLE, message: UNREACHABLE_MESSAGE }
  if (!hasApiError && [502, 503, 504].includes(status)) return { code: UNREACHABLE, message: UNREACHABLE_MESSAGE }
  if (status === 401) return { code: 'unauthorized', message: 'Your session ended. Sign in again.' }
  const text = hasApiError ? data.error : ''
  const plainServerText = text && !/^[a-z][a-z0-9_]*$/.test(text) ? text : ''
  // 403 messages from the API say what is missing (e.g. which role is needed); keep them.
  if (status === 403) return { code: 'forbidden', message: plainServerText || "You don't have access to this." }
  if (status === 429) return { code: 'rate_limited', message: plainServerText || 'Too many requests. Wait a moment and try again.' }
  // Validation failures carry the reasons in `details` ("name: Give the key a name."): show the reasons.
  if (status === 400 && Array.isArray(data?.details) && data.details.length) {
    const reasons = data.details.filter(d => typeof d === 'string').map(d => d.replace(/^[\w.]*:\s*/, '')).filter(Boolean)
    if (reasons.length) return { code: 'invalid_request', message: reasons.join(' ') }
  }
  const code = /^[a-z][a-z0-9_]*$/.test(text) ? text : undefined
  const message = data?.message || (code ? '' : text) || `The server returned an error (${status}).`
  return { code, message }
}

/**
 * Turn /api/health (or the error from fetching it) into one status the UI shows.
 * state: 'checking' | 'ready' | 'limited' | 'speech-offline' | 'offline'
 */
export function summarizeHealth(health, error) {
  if (!health && !error) return { state: 'checking', label: 'Checking server…', detail: '', engines: [] }
  if (error || !health?.ok) {
    return {
      state: 'offline',
      label: 'Server offline',
      detail: `${UNREACHABLE_MESSAGE} Transcription, the library and meetings need it.`,
      engines: [],
    }
  }
  const stt = health.stt || {}
  const engines = Object.entries(stt.engines || {})
    .filter(([, engine]) => engine && engine.ready)
    .map(([name, engine]) => ({ name, model: engine.model || null }))
  const voice = health.tts?.reachable === true
  if (!stt.reachable) {
    return {
      state: 'speech-offline', label: 'Speech engine offline', voice, engines,
      detail: 'The server is up, but its speech recognition service is not answering. New transcriptions will wait until it is back.',
    }
  }
  if (!engines.length) {
    return {
      state: 'speech-offline', label: 'Speech engine starting', voice, engines,
      detail: 'The speech recognition service is up but no model has finished loading yet.',
    }
  }
  return {
    state: voice ? 'ready' : 'limited',
    label: 'Ready',
    voice,
    engines,
    detail: `Transcribing with ${engines.map(engineLabel).join(' and ')}.${voice ? '' : ' Read-aloud is not available on this server.'}`,
  }
}

const ENGINE_NAMES = { whisper: 'Whisper', omnilingual: 'Omnilingual', mms: 'MMS' }

export function engineLabel({ name, model }) {
  const base = ENGINE_NAMES[name] || name
  return model ? `${base} (${model})` : base
}

/** Can this server transcribe a language right now? */
export function languageAvailability(lang) {
  if (!lang) return { transcribe: true, label: '' }
  const engines = lang.engines || []
  if (!engines.length) {
    return { transcribe: false, label: 'No speech engine installed for this language on this server' }
  }
  return { transcribe: true, label: `Transcribed with ${engines.map(name => ENGINE_NAMES[name] || name).join(' or ')}` }
}

/** Counts for the language list. "listed" is the catalog; "withEngine" is how many are routed to an installed
 * recognition engine whose own language list includes them. That is a route, not measured accuracy. */
export function catalogSummary(catalog) {
  const languages = catalog?.languages || []
  return {
    listed: catalog?.total ?? languages.length,
    withEngine: languages.filter(lang => (lang.engines || []).length > 0).length,
    withVoice: catalog?.withTts ?? languages.filter(lang => lang.tts?.voices > 0).length,
  }
}

/** Search the catalog by name, code, ISO 639-1, Whisper code or alias; runnable languages first. */
export function searchLanguages(languages, query, limit = 60) {
  const n = (query || '').trim().toLowerCase()
  const matches = lang => !n || lang.name.toLowerCase().includes(n) || lang.code.toLowerCase().startsWith(n)
    || lang.iso1 === n || lang.whisper === n || (lang.aliases || []).some(alias => alias.toLowerCase().includes(n))
  const found = (languages || []).filter(matches)
  const runnable = found.filter(lang => (lang.engines || []).length)
  const listed = found.filter(lang => !(lang.engines || []).length)
  return [...runnable, ...listed].slice(0, limit)
}

/** Plain words for a job state. */
export function jobStatusLabel(job) {
  switch (job?.status) {
    case 'queued': return 'Waiting to start'
    case 'running': return job.progress ? `Transcribing · ${job.progress}%` : 'Transcribing'
    case 'succeeded': return 'Done'
    case 'failed': return 'Failed'
    case 'canceled': return 'Canceled'
    default: return job?.status || 'Unknown'
  }
}

/**
 * What to tell someone when a transcription stops partway. Only states what the client
 * knows: whether the server acknowledged the upload (returned a job id), and the job's
 * last state this page saw. It does not promise the job will finish: the server stores the
 * upload and a queued job row before answering, but a job interrupted mid-run is not
 * recovered automatically.
 *   stage: 'upload' (no job id yet) | 'job' (server returned a job)
 */
export function transcribeFailureMessage({ stage, error, lastJob }) {
  const offline = error?.code === UNREACHABLE || error?.code === 'connection_lost'
  if (stage === 'upload') {
    if (offline) return "The upload didn't finish: the server never confirmed it received the recording, so it may not have been saved. Try again once the server is back."
    return error?.message || "The upload didn't go through. Try again."
  }
  if (offline) {
    const seen = lastJob ? jobStatusLabel(lastJob).toLowerCase() : 'waiting to start'
    return `The server accepted this recording, then the connection dropped. Its last known state was "${seen}". This page can't follow it any more; check Recent once the server is back to see whether it finished.`
  }
  return error?.message || 'Transcription failed.'
}

/**
 * One honest sentence about language coverage: how many listed languages have a recognition engine set
 * up here (a route), and that accuracy is a separate, mostly unmeasured question.
 */
export function coverageSentence({ listed, withEngine }) {
  const n = withEngine.toLocaleString('en-US'), m = listed.toLocaleString('en-US')
  if (!withEngine) return `No speech recognition engine is set up for any of the ${m} listed languages yet.`
  return `Speech recognition is set up for ${n} of ${m} listed languages on this server. Accuracy varies by language and has been measured for only a few.`
}
