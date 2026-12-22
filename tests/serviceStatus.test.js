import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  UNREACHABLE, UNREACHABLE_MESSAGE, catalogSummary, classifyResponse, coverageSentence, isUnreachable, jobStatusLabel,
  languageAvailability, searchLanguages, summarizeHealth,
} from '../src/utils/serviceStatus.js'

// Real shape of GET /api/health from a running single-user stack (Whisper base only,
// TTS not wired to the API), captured 2026-12-22.
const whisperOnly = {
  ok: true, name: 'semaje', mode: 'single-user',
  stt: { reachable: true, backend: 'faster-whisper', engines: { whisper: { backend: 'faster-whisper', model: 'base', ready: true }, omnilingual: null } },
  tts: { reachable: false, allowNoncommercial: null }, llmAdapter: 'ollama',
}

test('proxy 502/503/504 without a semaje error body means the API is unreachable', () => {
  for (const status of [502, 503, 504]) {
    assert.deepEqual(classifyResponse(status, null), { code: UNREACHABLE, message: UNREACHABLE_MESSAGE })
    assert.equal(classifyResponse(status, {}).code, UNREACHABLE)
  }
})

test('a 503 the API itself sent keeps its own code and message', () => {
  const out = classifyResponse(503, { error: 'meeting_bot_not_configured', message: 'The meeting bot is not set up.' })
  assert.deepEqual(out, { code: 'meeting_bot_not_configured', message: 'The meeting bot is not set up.' })
})

test('the dev proxy tells us explicitly when the API is down', () => {
  assert.equal(classifyResponse(502, { error: UNREACHABLE, message: 'x' }).code, UNREACHABLE)
})

test('sentence errors become the message; machine codes are never shown raw', () => {
  assert.deepEqual(classifyResponse(400, { error: 'Audio file is empty.' }), { code: undefined, message: 'Audio file is empty.' })
  assert.equal(classifyResponse(500, { error: 'internal_error' }).message, 'The server returned an error (500).')
  assert.equal(classifyResponse(500, null).message, 'The server returned an error (500).')
  assert.match(classifyResponse(401, {}).message, /Sign in again/)
})

test('isUnreachable reads the code, not the wording', () => {
  assert.equal(isUnreachable({ code: UNREACHABLE }), true)
  assert.equal(isUnreachable(new Error(UNREACHABLE_MESSAGE)), false)
  assert.equal(isUnreachable(null), false)
})

test('health: nothing yet is "checking", never "ready"', () => {
  assert.equal(summarizeHealth(null, null).state, 'checking')
})

test('health: a failed fetch is offline and says what is affected', () => {
  const s = summarizeHealth(null, new Error('boom'))
  assert.equal(s.state, 'offline')
  assert.match(s.detail, /Can't reach the Semaje server/)
})

test('health: Whisper-only with TTS unreachable is usable but limited, and names the model', () => {
  const s = summarizeHealth(whisperOnly)
  assert.equal(s.state, 'limited')
  assert.deepEqual(s.engines, [{ name: 'whisper', model: 'base' }])
  assert.match(s.detail, /Whisper \(base\)/)
  assert.match(s.detail, /Read-aloud is not available/)
  assert.doesNotMatch(s.detail, /Omnilingual/)
})

test('health: API up but STT down is not "ready"', () => {
  const s = summarizeHealth({ ...whisperOnly, stt: { reachable: false, engines: null } })
  assert.equal(s.state, 'speech-offline')
  assert.match(s.detail, /speech recognition service is not answering/)
})

test('health: STT up with no loaded engine is "starting"', () => {
  const s = summarizeHealth({ ...whisperOnly, stt: { reachable: true, engines: { whisper: { ready: false }, omnilingual: null } } })
  assert.equal(s.state, 'speech-offline')
  assert.equal(s.label, 'Speech engine starting')
})

test('health: both engines and TTS ready is "ready"', () => {
  const s = summarizeHealth({
    ...whisperOnly,
    stt: { reachable: true, engines: { whisper: { model: 'base', ready: true }, omnilingual: { model: 'omniASR_CTC_300M_v2', ready: true } } },
    tts: { reachable: true },
  })
  assert.equal(s.state, 'ready')
  assert.match(s.detail, /Whisper \(base\) and Omnilingual \(omniASR_CTC_300M_v2\)/)
})

const catalog = {
  total: 1693, withTts: 0,
  languages: [
    { code: 'kik_Latn', name: 'Kikuyu', engines: [], aliases: ['Gikuyu'] },
    { code: 'swh_Latn', name: 'Swahili', iso1: 'sw', whisper: 'sw', engines: ['whisper'], aliases: ['Kiswahili'] },
    { code: 'luo_Latn', name: 'Luo (Kenya and Tanzania)', engines: [], aliases: ['Dholuo'] },
    { code: 'eng_Latn', name: 'English', iso1: 'en', whisper: 'en', engines: ['whisper'] },
  ],
}

test('catalog size is never reported as withEngine coverage', () => {
  assert.deepEqual(catalogSummary(catalog), { listed: 1693, withEngine: 2, withVoice: 0 })
})

test('a listed language with no engine says so instead of pretending', () => {
  const kikuyu = languageAvailability(catalog.languages[0])
  assert.equal(kikuyu.transcribe, false)
  assert.match(kikuyu.label, /No speech engine installed/)
  assert.deepEqual(languageAvailability(catalog.languages[1]), { transcribe: true, label: 'Transcribed with Whisper' })
})

test('search matches names, codes and aliases, runnable languages first', () => {
  assert.deepEqual(searchLanguages(catalog.languages, 'gikuyu').map(l => l.code), ['kik_Latn'])
  assert.deepEqual(searchLanguages(catalog.languages, 'sw').map(l => l.code), ['swh_Latn'])
  assert.deepEqual(searchLanguages(catalog.languages, 'dholuo').map(l => l.code), ['luo_Latn'])
  assert.deepEqual(searchLanguages(catalog.languages, '').map(l => l.code), ['swh_Latn', 'eng_Latn', 'kik_Latn', 'luo_Latn'])
  assert.equal(searchLanguages(catalog.languages, '', 1).length, 1)
})

test('job states read as plain words', () => {
  assert.equal(jobStatusLabel({ status: 'queued' }), 'Waiting to start')
  assert.equal(jobStatusLabel({ status: 'running', progress: 40 }), 'Transcribing · 40%')
  assert.equal(jobStatusLabel({ status: 'running', progress: 0 }), 'Transcribing')
  assert.equal(jobStatusLabel({ status: 'succeeded' }), 'Done')
})

test('connection lost before the server acknowledged the upload: may not be saved, no job claimed', async () => {
  const { transcribeFailureMessage } = await import('../src/utils/serviceStatus.js')
  const msg = transcribeFailureMessage({ stage: 'upload', error: { code: UNREACHABLE } })
  assert.match(msg, /never confirmed/)
  assert.match(msg, /may not have been saved/)
  assert.doesNotMatch(msg, /accepted|safe/)
})

test('connection lost after the server returned a job: last known state only, no promise', async () => {
  const { transcribeFailureMessage } = await import('../src/utils/serviceStatus.js')
  const msg = transcribeFailureMessage({ stage: 'job', error: { code: 'connection_lost' }, lastJob: { status: 'running', progress: 40 } })
  assert.match(msg, /server accepted this recording/)
  assert.match(msg, /last known state was "transcribing · 40%"/)
  assert.match(msg, /whether it finished/)
  assert.doesNotMatch(msg, /safe|will finish|still queued/)
  assert.match(transcribeFailureMessage({ stage: 'job', error: { code: UNREACHABLE } }), /"waiting to start"/)
})

test('real errors keep their own message at either stage', async () => {
  const { transcribeFailureMessage } = await import('../src/utils/serviceStatus.js')
  assert.equal(transcribeFailureMessage({ stage: 'upload', error: new Error('Audio file is empty.') }), 'Audio file is empty.')
  assert.equal(transcribeFailureMessage({ stage: 'job', error: new Error('Transcription failed: model crashed') }), 'Transcription failed: model crashed')
})

test('coverage wording states a route, never measured accuracy', () => {
  const text = coverageSentence({ listed: 1693, withEngine: 1674 })
  assert.equal(text, 'Speech recognition is set up for 1,674 of 1,693 listed languages on this server. Accuracy varies by language and has been measured for only a few.')
  assert.doesNotMatch(text, /can be transcribed|supports \d|accurate/i)
  assert.equal(coverageSentence({ listed: 1693, withEngine: 0 }), 'No speech recognition engine is set up for any of the 1,693 listed languages yet.')
})

test('classifyResponse keeps the reason a request was refused', () => {
  assert.deepEqual(classifyResponse(400, { error: 'Invalid request', details: ['name: Give the key a name.'] }),
    { code: 'invalid_request', message: 'Give the key a name.' })
  assert.equal(classifyResponse(400, { error: 'Invalid request', details: ['scopes: Array must contain at least 1 element(s)', 'name: Required'] }).message,
    'Array must contain at least 1 element(s) Required')
  assert.equal(classifyResponse(400, { error: 'Invalid request' }).message, 'Invalid request')
  assert.equal(classifyResponse(403, { error: 'Your role (viewer) cannot do this; it needs member or higher.' }).message,
    'Your role (viewer) cannot do this; it needs member or higher.')
  assert.equal(classifyResponse(403, {}).message, "You don't have access to this.")
  assert.equal(classifyResponse(403, { error: 'forbidden' }).message, "You don't have access to this.", 'a bare code is not shown')
  assert.equal(classifyResponse(429, { error: 'Too many attempts. Try again in 5 minutes.' }).message, 'Too many attempts. Try again in 5 minutes.')
})
