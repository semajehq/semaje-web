// In-process stand-in for the semaje API, for rendered UI tests only.
// Response shapes mirror the real API (captured from a running single-user stack on
// 2026-12-22). `stop()` closes the port so the dev proxy sees a real ECONNREFUSED.
import http from 'node:http'
import { readFileSync } from 'node:fs'

const tasks = JSON.parse(readFileSync(new URL('./fixtures/tasks.json', import.meta.url), 'utf8'))

const LANGS = [
  { code: 'eng_Latn', name: 'English', iso1: 'en', whisper: 'en', aliases: [], engines: ['whisper'], whisperStrong: true },
  { code: 'swh_Latn', name: 'Swahili', iso1: 'sw', whisper: 'sw', aliases: ['Kiswahili'], engines: ['whisper'], whisperStrong: false },
  { code: 'kik_Latn', name: 'Kikuyu', aliases: ['Gikuyu'], engines: [], whisperStrong: false },
  { code: 'luo_Latn', name: 'Luo (Kenya and Tanzania)', aliases: ['Dholuo'], engines: [], whisperStrong: false },
].map(l => ({ ...l, translate: false, tts: { voices: 0, engines: [] } }))

export const HEALTH = {
  whisperOnly: {
    ok: true, name: 'semaje', mode: 'single-user', llmAdapter: 'ollama',
    stt: { reachable: true, backend: 'faster-whisper', engines: { whisper: { backend: 'faster-whisper', model: 'base', ready: true }, omnilingual: null } },
    tts: { reachable: false, allowNoncommercial: null },
  },
  speechOffline: {
    ok: true, name: 'semaje', mode: 'single-user', llmAdapter: 'ollama',
    stt: { reachable: false, backend: null, engines: null }, tts: { reachable: false, allowNoncommercial: null },
  },
}

export function createMockApi() {
  const state = {
    health: HEALTH.whisperOnly,
    transcripts: [],
    jobs: [],
    ingest: 'accept', // 'accept' | 'drop' (destroy the socket before answering)
    jobPoll: 'normal', // 'normal' | 'down' (502 with no body, like a proxy whose upstream died)
    requests: [],
    apiKeys: [],
    integrations: { strictLocal: false, webhookSigning: true, adapters: { local: true, nextcloud: false, slack: false, teams: false, email: false },
      sharing: { enabled: true, localOnly: true }, webhooks: [], deliveries: [] },
    apiKeyCreateDelayMs: 0,
    apiKeyCreateFail: null, // e.g. { status: 403, body: { error: '...' } }
  }
  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const handler = (req, res) => {
    const url = new URL(req.url, 'http://x')
    state.requests.push(`${req.method} ${url.pathname}`)
    const p = url.pathname
    if (p === '/api/health') return send(res, 200, state.health)
    if (p === '/api/tasks') return send(res, 200, tasks)
    if (p === '/api/languages') {
      return send(res, 200, { total: 1693, available: ['whisper'], ttsNoncommercial: false, withTts: 0, languages: LANGS })
    }
    if (p === '/api/jobs' && req.method === 'GET') return send(res, 200, { jobs: state.jobs })
    if (p.startsWith('/api/jobs/')) {
      if (state.jobPoll === 'down') { res.writeHead(502); return res.end() }
      const job = state.jobs.find(j => j.id === p.split('/')[3])
      return job ? send(res, 200, { job }) : send(res, 404, { error: 'Job not found' })
    }
    if (p === '/api/ingest') {
      if (state.ingest === 'drop') { req.socket.destroy(); return }
      req.resume()
      req.on('end', () => {
        const job = { id: 'job-1', status: 'running', progress: 40, input: { title: 'sample', source: 'upload' }, created_at: new Date().toISOString() }
        state.jobs = [job]
        send(res, 201, { job })
      })
      return
    }
    if (p === '/api/search') {
      const q = url.searchParams.get('q') || ''
      return send(res, 200, { results: state.transcripts.filter(t => t.title.includes(q)) })
    }
    if (p === '/api/transcripts') return send(res, 200, { transcripts: state.transcripts })
    if (p === '/api/collections') return send(res, 200, { collections: [] })
    if (p === '/api/saved-searches') return send(res, 200, { savedSearches: [] })
    if (p === '/api/meeting-bot/status') return send(res, 200, { configured: false, reachable: false, googleSignedIn: false, busy: false })
    if (p === '/api/meeting-bot/runs') return send(res, 200, { runs: [], botConfigured: false })
    if (p === '/api/calendar-feeds') return send(res, 200, { feeds: [] })
    if (p === '/api/integrations' && req.method === 'GET') return send(res, 200, state.integrations)
    if (p === '/api/integrations/webhooks' && req.method === 'POST') {
      let raw = ''
      req.on('data', c => { raw += c })
      req.on('end', () => {
        const body = JSON.parse(raw || '{}')
        const webhook = { id: `wh-${state.integrations.webhooks.length + 1}`, name: body.name, url: body.url, events: body.events, created_at: new Date().toISOString() }
        state.integrations.webhooks.unshift(webhook)
        send(res, 201, { webhook })
      })
      return
    }
    if (p.startsWith('/api/integrations/webhooks/') && req.method === 'DELETE') {
      state.integrations.webhooks = state.integrations.webhooks.filter(w => w.id !== p.split('/')[4])
      return send(res, 200, { deleted: p.split('/')[4] })
    }
    // API keys: same validation as the real server (packages/schemas CreateApiKeyRequest); synthetic tokens only.
    if (p === '/api/api-keys' && req.method === 'GET') return send(res, 200, { apiKeys: state.apiKeys })
    if (p === '/api/api-keys' && req.method === 'POST') {
      let raw = ''
      req.on('data', c => { raw += c })
      req.on('end', async () => {
        await new Promise(r => setTimeout(r, state.apiKeyCreateDelayMs))
        if (state.apiKeyCreateFail) return send(res, state.apiKeyCreateFail.status, state.apiKeyCreateFail.body)
        const body = JSON.parse(raw || '{}')
        const name = typeof body.name === 'string' ? body.name.trim() : ''
        if (!name) return send(res, 400, { error: 'Invalid request', details: ['name: Give the key a name.'] })
        const n = state.apiKeys.length + 1
        const apiKey = { id: `key-${n}`, name, key_prefix: `mock${n}`, scopes: body.scopes, created_at: new Date().toISOString(), last_used_at: null }
        state.apiKeys.push(apiKey)
        send(res, 201, { apiKey, token: `smj_mock${n}_SYNTHETIC-NOT-A-REAL-KEY` })
      })
      return
    }
    if (p.startsWith('/api/api-keys/') && req.method === 'DELETE') {
      state.apiKeys = state.apiKeys.filter(k => k.id !== p.split('/')[3])
      return send(res, 200, { revoked: true })
    }
    return send(res, 404, { error: 'not_found' })
  }

  let server = null
  let port = 0
  const sockets = new Set()
  return {
    state,
    get port() { return port },
    async start(wanted = 0) {
      server = http.createServer(handler)
      server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)) })
      await new Promise(resolve => server.listen(wanted, '127.0.0.1', resolve))
      port = server.address().port
      return port
    },
    /** Close the port: later connections are refused, exactly like an API that is not running. */
    async stop() {
      if (!server) return
      for (const s of sockets) s.destroy()
      await new Promise(resolve => server.close(resolve))
      server = null
    },
  }
}
