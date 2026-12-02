import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// apiClient reads tokens from web storage at call time; give node a minimal stand-in.
const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.sessionStorage = store()
globalThis.localStorage = store()

const api = await import('../src/utils/apiClient.js')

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

test('other errors keep status and code; 503 for another reason is not "not configured"', async () => {
  respond(409, { error: 'run_not_cancellable', message: 'This run is past recording.' })
  await assert.rejects(api.cancelMeetingBotRun('r1'), error => {
    assert.equal(error.status, 409)
    assert.equal(error.code, 'run_not_cancellable')
    assert.equal(error.message, 'This run is past recording.')
    assert.equal(api.isMeetingBotNotConfigured(error), false)
    return true
  })
  respond(503, { error: 'unavailable' })
  await assert.rejects(api.getMeetingBotStatus(), error => !api.isMeetingBotNotConfigured(error) && error.status === 503)
  responses.push({ status: 500, body: null })
  await assert.rejects(api.listMeetingBotRuns(), /Server error 500/)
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
