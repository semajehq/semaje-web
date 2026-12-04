import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// apiClient reads tokens from web storage at call time; give node a minimal stand-in.
const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.sessionStorage = store()
globalThis.localStorage = store()

const api = await import('../src/utils/apiClient.js')
const { reconcileActionError, runActions } = await import('../src/utils/meetingBot.js')

let calls = []
let responses = []
const respond = (status, body) => responses.push({ status, body })

beforeEach(() => {
  calls = []
  responses = []
  sessionStorage.setItem('semaje_access_token', 'tok')
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body === undefined ? undefined : JSON.parse(init.body) })
    const next = responses.shift() || { status: 200, body: {} }
    return new Response(next.status === 204 ? null : JSON.stringify(next.body), { status: next.status, headers: { 'Content-Type': 'application/json' } })
  }
})

const run = { id: 'r 1', provider: 'meet', state: 'invited' }
const feed = { id: 'f1', label: 'Work', host: 'calendar.google.com', enabled: true }

test('status, list, get run', async () => {
  respond(200, { configured: true, reachable: true, googleSignedIn: false, busy: false })
  assert.deepEqual(await api.getMeetingBotStatus(), { configured: true, reachable: true, googleSignedIn: false, busy: false })
  respond(200, { runs: [run], botConfigured: true })
  assert.deepEqual(await api.listMeetingBotRuns(), { runs: [run], botConfigured: true })
  respond(200, { run, events: [{ state: 'invited', reason: null, detail: null, step: null, at: '2026-12-04T10:00:00Z' }] })
  const detail = await api.getMeetingBotRun('r 1')
  assert.equal(detail.events.length, 1)
  assert.deepEqual(calls.map(c => [c.method, c.url]), [
    ['GET', '/api/meeting-bot/status'],
    ['GET', '/api/meeting-bot/runs'],
    ['GET', '/api/meeting-bot/runs/r%201'],
  ])
  assert.equal(calls[0].headers.Authorization, 'Bearer tok')
})

test('create run sends CreateBotRunRequest without empty optionals', async () => {
  respond(201, { run })
  assert.deepEqual(await api.createMeetingBotRun({ joinUrl: 'https://meet.google.com/abc-defg-hij', provider: 'meet', title: '  ', botName: undefined, startsAt: undefined }), run)
  assert.deepEqual(calls[0], {
    url: '/api/meeting-bot/runs', method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
    body: { joinUrl: 'https://meet.google.com/abc-defg-hij', provider: 'meet' },
  })
  respond(201, { run })
  await api.createMeetingBotRun({ joinUrl: 'https://zoom.us/j/123456789', provider: 'zoom', title: 'Sync', startsAt: '2026-12-05T09:00:00.000Z', botName: 'Notes' })
  assert.deepEqual(calls[1].body, { joinUrl: 'https://zoom.us/j/123456789', provider: 'zoom', title: 'Sync', startsAt: '2026-12-05T09:00:00.000Z', botName: 'Notes' })
})

test('503 meeting_bot_not_configured is a typed error', async () => {
  respond(503, { error: 'meeting_bot_not_configured' })
  await assert.rejects(api.createMeetingBotRun({ joinUrl: 'https://meet.google.com/abc-defg-hij' }), error => {
    assert.ok(error instanceof api.MeetingBotNotConfiguredError)
    assert.ok(error instanceof api.ApiError)
    assert.equal(api.isMeetingBotNotConfigured(error), true)
    assert.equal(error.status, 503)
    return true
  })
})

test('503 carries the platform message', async () => {
  respond(503, { error: 'meeting_bot_not_configured', message: 'The meeting bot is not deployed. Start it with the meeting-bot compose profile.' })
  await assert.rejects(api.startMeetingBotRun('r1'), error => {
    assert.equal(api.isMeetingBotNotConfigured(error), true)
    assert.match(error.message, /not deployed/)
    return true
  })
})

test('cancel errors use the real platform bodies and drive the run controls', async () => {
  const runs = [{ id: 'r1', state: 'recording' }, { id: 'r2', state: 'invited' }]

  // 409: "Run is already <state>." is a sentence, not a code. The list refetches.
  respond(409, { error: 'Run is already complete.' })
  const conflict = await api.cancelMeetingBotRun('r1').catch(e => e)
  assert.equal(conflict.status, 409)
  assert.equal(conflict.code, undefined)
  assert.equal(conflict.message, 'Run is already complete.')
  assert.equal(api.isMeetingBotNotConfigured(conflict), false)
  const afterConflict = reconcileActionError(runs, 'r1', conflict)
  assert.equal(afterConflict.refresh, true)
  // After the refetch the server copy is complete: Stop goes away, the transcript link appears.
  assert.deepEqual(runActions({ id: 'r1', state: 'complete', transcript_id: 't9' }), { joinNow: false, cancel: false, stop: false, transcript: true })

  // 502: stop requested but the bot did not confirm. body.run is applied, Stop stays available to retry.
  respond(502, { error: 'The bot did not confirm it is leaving. Try again.', run: { id: 'r1', state: 'recording', updated_at: '2026-12-04T12:00:00Z' } })
  const badGateway = await api.cancelMeetingBotRun('r1').catch(e => e)
  assert.equal(badGateway.status, 502)
  assert.equal(badGateway.body.run.id, 'r1')
  const after502 = reconcileActionError(runs, 'r1', badGateway)
  assert.equal(after502.runs[0].updated_at, '2026-12-04T12:00:00Z')
  assert.equal(runActions(after502.runs[0]).stop, true)
  assert.equal(after502.refresh, true)

  // 404: the run is gone, drop its row.
  respond(404, { error: 'Bot run not found' })
  const missing = await api.cancelMeetingBotRun('r2').catch(e => e)
  assert.equal(missing.status, 404)
  assert.equal(missing.message, 'Bot run not found')
  assert.deepEqual(reconcileActionError(runs, 'r2', missing).runs.map(r => r.id), ['r1'])

  // Network or 500: nothing to fold in.
  assert.deepEqual(reconcileActionError(runs, 'r1', new Error('offline')), { runs, refresh: false })
})

test('a null or non-JSON error body still yields a status error', async () => {
  responses.push({ status: 500, body: null })
  await assert.rejects(api.listMeetingBotRuns(), /Server error 500/)
  respond(503, { error: 'unavailable' })
  await assert.rejects(api.getMeetingBotStatus(), error => !api.isMeetingBotNotConfigured(error) && error.status === 503 && error.code === 'unavailable')
})

test('feed 404 surfaces status so the panel can drop the row', async () => {
  respond(404, { error: 'Calendar feed not found' })
  await assert.rejects(api.pollCalendarFeed('gone'), error => error.status === 404 && error.message === 'Calendar feed not found')
})

test('start and cancel POST to the run endpoints and return the run', async () => {
  respond(200, { run: { ...run, state: 'joining' } })
  assert.equal((await api.startMeetingBotRun('r1')).state, 'joining')
  respond(200, { run: { ...run, state: 'cancelled' } })
  assert.equal((await api.cancelMeetingBotRun('r1')).state, 'cancelled')
  assert.deepEqual(calls.map(c => [c.method, c.url, c.body]), [
    ['POST', '/api/meeting-bot/runs/r1/start', undefined],
    ['POST', '/api/meeting-bot/runs/r1/cancel', undefined],
  ])
})

test('calendar feed calls', async () => {
  respond(200, { feeds: [feed] })
  assert.deepEqual(await api.listCalendarFeeds(), [feed])
  respond(201, { feed })
  await api.createCalendarFeed({ label: ' Work ', url: ' https://calendar.google.com/calendar/ical/x/private-y/basic.ics ', timezone: 'Africa/Nairobi', enabled: true, botName: '' })
  respond(200, { feed: { ...feed, enabled: false } })
  assert.equal((await api.updateCalendarFeed('f1', { enabled: false })).enabled, false)
  respond(200, { feed })
  await api.pollCalendarFeed('f1')
  respond(204)
  assert.equal(await api.deleteCalendarFeed('f1'), undefined)
  assert.deepEqual(calls.map(c => [c.method, c.url, c.body]), [
    ['GET', '/api/calendar-feeds', undefined],
    ['POST', '/api/calendar-feeds', { label: 'Work', url: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics', timezone: 'Africa/Nairobi', enabled: true }],
    ['PATCH', '/api/calendar-feeds/f1', { enabled: false }],
    ['POST', '/api/calendar-feeds/f1/poll', undefined],
    ['DELETE', '/api/calendar-feeds/f1', undefined],
  ])
})

test('PATCH keeps enabled:false (falsy but meaningful)', async () => {
  respond(200, { feed })
  await api.updateCalendarFeed('f1', { enabled: false, label: undefined, timezone: 'UTC' })
  assert.deepEqual(calls[0].body, { enabled: false, timezone: 'UTC' })
})
