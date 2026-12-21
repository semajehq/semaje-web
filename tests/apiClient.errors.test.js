import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.sessionStorage = store()
globalThis.localStorage = store()

const api = await import('../src/utils/apiClient.js')
const { UNREACHABLE } = await import('../src/utils/serviceStatus.js')

let handler
beforeEach(() => { globalThis.fetch = async (...args) => handler(...args) })
const text = (status, body, type = 'text/plain') => new Response(body, { status, headers: { 'Content-Type': type } })
const json = (status, body) => text(status, JSON.stringify(body), 'application/json')

test('connection refused (fetch throws) becomes api_unreachable, not a raw TypeError', async () => {
  handler = async () => { throw new TypeError('Failed to fetch') }
  await assert.rejects(api.listJobs(5), error => error.code === UNREACHABLE && /Can't reach the Semaje server/.test(error.message))
})

test('Vite/nginx 502 with an empty or HTML body is api_unreachable for every client path', async () => {
  for (const body of ['', '<html><body>502 Bad Gateway</body></html>']) {
    handler = async () => text(502, body, 'text/html')
    await assert.rejects(api.listLanguages(), error => error.code === UNREACHABLE)
    await assert.rejects(api.searchKnowledge({}), error => error.code === UNREACHABLE)
    // Meeting bot calls go through their own parser; they must agree.
    await assert.rejects(api.getMeetingBotStatus(), error => error.code === UNREACHABLE)
    await assert.rejects(api.listCalendarFeeds(), error => error.code === UNREACHABLE)
  }
})

test('a real API error keeps its sentence', async () => {
  handler = async () => json(400, { error: 'Unsupported audio format.' })
  await assert.rejects(api.listJobs(), error => error.status === 400 && error.message === 'Unsupported audio format.')
})

test('meeting_bot_not_configured is still recognised, not mistaken for an outage', async () => {
  handler = async () => json(503, { error: 'meeting_bot_not_configured', message: 'Not set up.' })
  await assert.rejects(api.getMeetingBotStatus(), error => api.isMeetingBotNotConfigured(error))
})

test('getHealth returns the body and fails as unreachable when the API is down', async () => {
  handler = async () => json(200, { ok: true, name: 'semaje' })
  assert.deepEqual(await api.getHealth(), { ok: true, name: 'semaje' })
  handler = async () => text(504, '')
  await assert.rejects(api.getHealth(), error => error.code === UNREACHABLE)
})

test('pollJob rides out a short outage and resumes', async () => {
  const replies = [
    () => { throw Object.assign(new Error('down'), { code: UNREACHABLE }) },
    () => ({ status: 'running', progress: 50 }),
    () => { throw Object.assign(new Error('down'), { code: UNREACHABLE }) },
    () => ({ status: 'succeeded', transcript_id: 't1' }),
  ]
  const outages = []
  const sleeps = []
  const job = await api.pollJob('j1', {
    fetchJob: async () => replies.shift()(), sleep: async ms => { sleeps.push(ms) }, onOutage: n => outages.push(n),
  })
  assert.equal(job.transcript_id, 't1')
  assert.deepEqual(outages, [1, 1])
  assert.deepEqual(sleeps, [2000, 2000, 2000])
})

test('pollJob gives up after maxOutages with connection_lost and no promise about the job', async () => {
  const sleeps = []
  await assert.rejects(
    api.pollJob('j1', { maxOutages: 3, fetchJob: async () => { throw Object.assign(new Error('down'), { code: UNREACHABLE }) }, sleep: async ms => { sleeps.push(ms) } }),
    error => error.code === 'connection_lost' && !/safe|still queued/.test(error.message),
  )
  assert.deepEqual(sleeps, [2000, 4000, 8000])
})

test('pollJob does not swallow real errors', async () => {
  await assert.rejects(
    api.pollJob('j1', { fetchJob: async () => { throw Object.assign(new Error('Job not found'), { status: 404 }) }, sleep: async () => {} }),
    /Job not found/,
  )
})
