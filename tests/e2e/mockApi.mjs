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
  bothEngines: {
    ok: true, name: 'semaje', mode: 'single-user', llmAdapter: 'ollama',
    stt: { reachable: true, backend: 'faster-whisper', engines: { whisper: { backend: 'faster-whisper', model: 'base', ready: true }, omnilingual: { backend: 'omnilingual', model: 'omniASR_CTC_300M_v2', ready: true } } },
    tts: { reachable: true, allowNoncommercial: false },
  },
  speechOffline: {
    ok: true, name: 'semaje', mode: 'single-user', llmAdapter: 'ollama',
    stt: { reachable: false, backend: null, engines: null }, tts: { reachable: false, allowNoncommercial: null },
  },
}

// Mirrors services/llm/src/discovery.ts LLM_PROVIDERS (shape and availability).
const LLM_PROVIDERS = [
  { id: 'ollama', name: 'Ollama', kind: 'local', connection: 'endpoint', adapter: 'ollama', discovery: true, privacy: 'Transcripts stay on the machine running Ollama.', cost: 'Free software.' },
  { id: 'openai-compatible-local', name: 'llama.cpp, LM Studio, vLLM or LocalAI', kind: 'local', connection: 'endpoint', adapter: 'llama-cpp', discovery: true, privacy: 'Transcripts stay local.', cost: 'Free software.' },
  { id: 'claude-local', name: 'Claude Code (local CLI)', kind: 'local', connection: 'cli', adapter: 'claude-local', discovery: false, privacy: 'Runs claude on the server.', cost: 'Billed to that account.' },
  { id: 'openai', name: 'OpenAI', kind: 'hosted', connection: 'api-key', adapter: null, discovery: false, privacy: 'Transcripts would be sent to OpenAI.', cost: 'Paid per token.', note: 'Not available on this server.' },
  { id: 'anthropic', name: 'Anthropic API', kind: 'hosted', connection: 'api-key', adapter: null, discovery: false, privacy: 'Transcripts would be sent to Anthropic.', cost: 'Paid per token.', note: 'Not available on this server.' },
]

export function createMockApi() {
  const state = {
    health: HEALTH.whisperOnly,
    transcripts: [],
    jobs: [],
    ingest: 'accept', // 'accept' | 'drop' (destroy the socket before answering)
    jobPoll: 'normal', // 'normal' | 'down' (502 with no body, like a proxy whose upstream died)
    requests: [],
    apiKeys: [],
    observability: null, // set to fill Activity and logs; null answers 404
    workspace: null, // set to fill Settings (GET /api/admin/security); null answers 404
    sso: { enabled: true, displayName: 'Example SSO', passwordLogin: true },
    ssoRedirect: '/login/callback#handoff=h-1&return=%2Flibrary',
    ssoHandoffs: new Set(['h-1']),
    sttRuntime: {
      active: { backend: 'faster-whisper', model: 'base' },
      activeByFamily: { whisper: { backend: 'faster-whisper', model: 'base' }, omnilingual: { model: 'omniASR_CTC_300M_v2' } },
      hardware: { os: 'darwin', arch: 'arm64', cpuCount: 10, ramMb: 16384, device: 'cpu', computeType: 'int8', recommendedModel: 'small', recommendedOmnilingualModel: 'omniASR_CTC_1B_v2', recommendedDiarizationModel: 'wespeaker-campplus' },
      queue: { workerSlots: 1, maxQueuedJobs: 100 },
      // Captured read-only from a running instance on 2026-12-22 (trimmed).
      models: [
        { backend: 'faster-whisper', id: 'base', family: 'whisper', label: 'Whisper base', active: true, installed: true, cachedBytes: 147888061, available: true, accuracy: 'good', speed: 'very fast', languages: 99, diskMb: 145, ramMb: 1000 },
        { backend: 'faster-whisper', id: 'large-v3', family: 'whisper', label: 'Whisper large-v3', active: false, installed: false, cachedBytes: 0, available: true, accuracy: 'highest', speed: 'slow', languages: 99, diskMb: 3100, ramMb: 6000 },
        { backend: 'omnilingual', id: 'omniASR_CTC_300M_v2', family: 'omnilingual', label: 'Omnilingual CTC 300M', active: true, installed: true, cachedBytes: 0, available: true, accuracy: 'good', speed: 'fast', languages: 1600, diskMb: 1300, ramMb: 2000 },
        { backend: 'omnilingual', id: 'omniASR_LLM_1B_v2', family: 'omnilingual', label: 'Omnilingual LLM 1B', active: false, installed: true, cachedBytes: 4200000000, available: true, accuracy: 'high', speed: 'slow', languages: 1600, diskMb: 4000, ramMb: 8000 },
        { backend: 'faster-whisper', id: 'base.en', family: 'whisper', label: 'Base English', active: false, installed: false, cachedBytes: 0, available: true, speed: 'very fast', summary: 'English version of Base.', language: 'eng', languageName: 'English', languages: 1, diskMb: 148, ramMb: 1500, license: { spdx: 'MIT', url: 'https://example.test' }, download: null },
        // Shape of semaje-stt 2.2.0 models.py DIARIZATION_MODELS as served by GET /models.
        { backend: 'diarization', id: 'wespeaker-campplus', family: 'diarization', label: 'WeSpeaker CAM++', active: false, installed: false, cachedBytes: 0, available: true, speed: 'fastest', summary: 'Good default: fast, and the best in our tests.', diskMb: 35, ramMb: 500, license: { spdx: 'CC-BY-4.0', url: 'https://example.test' } },
        { backend: 'diarization', id: 'nemo-titanet-large', family: 'diarization', label: 'NVIDIA TitaNet Large', active: false, installed: false, cachedBytes: 0, available: true, speed: 'balanced', summary: 'NVIDIA NeMo voice model.', diskMb: 107, ramMb: 900, license: { spdx: 'CC-BY-4.0', url: 'https://example.test' } },
      ],
    },
    llmConfig: { adapter: 'ollama', endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5:3b', preset: { summary: true, decisions: true, actionItems: true, risks: true, followUps: true, chapters: true } },
    llmDiscovery: { ollama: { status: 'ok', models: [{ name: 'llama3.2:1b', sizeBytes: 1300000000 }, { name: 'qwen2.5:3b', sizeBytes: 1900000000, parameterSize: '3.1B' }], message: '2 models installed.' },
      'llama-cpp': { status: 'unreachable', models: [], message: 'Nothing answered at http://127.0.0.1:8081 (fetch failed). Is the server running there?' } },
    llmTest: { ollama: { ok: false, error: 'model "qwen2.5:3b" not found, try pulling it first' }, 'llama-cpp': { ok: true, output: 'local intelligence ready', runtime: { runtimeMs: 820 } } },
    llmSaved: [],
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
      state.lastIngest = ''
      req.on('data', c => { state.lastIngest += c.toString('latin1') })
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
    const detail = p.match(/^\/api\/(?:transcripts|share)\/([\w-]+)$/)
    if (detail && req.method === 'GET') {
      const transcript = state.transcripts.find(t => t.id === detail[1])
      return transcript ? send(res, 200, { transcript }) : send(res, 404, { error: 'Transcript not found' })
    }
    if (p === '/api/collections') return send(res, 200, { collections: [] })
    if (p === '/api/saved-searches') return send(res, 200, { savedSearches: [] })
    if (p === '/api/meeting-bot/status') return send(res, 200, { configured: false, reachable: false, googleSignedIn: false, busy: false })
    if (p === '/api/meeting-bot/runs') return send(res, 200, { runs: [], botConfigured: false })
    if (p === '/api/calendar-feeds') return send(res, 200, { feeds: [] })
    if (p === '/api/admin/observability' && state.observability) return send(res, 200, state.observability)
    if (p === '/api/admin/security' && state.workspace) return send(res, 200, state.workspace)
    if (p === '/api/admin/stt') return send(res, 200, state.sttRuntime)
    if (p === '/api/admin/stt/models/download' || p === '/api/admin/stt/models/activate') {
      let raw = ''
      req.on('data', c => { raw += c })
      req.on('end', () => {
        const { backend, model, use = true, wait = true } = JSON.parse(raw)
        const same = state.sttRuntime.models.filter(m => m.backend === backend)
        const row = same.find(m => m.id === model)
        // Like semaje-stt 2.3.0: background downloads report on the row; the test moves them along.
        if (p.endsWith('download') && !wait && state.sttBackground) {
          row.download = { state: 'downloading', error: null, doneBytes: row.diskMb * 4e5, totalBytes: row.diskMb * 1e6 }
          return send(res, 202, { ok: true, started: true, backend, model })
        }
        if (row.language && p.endsWith('activate')) {
          row.active = use
          return send(res, 200, { ok: true })
        }
        if (p.endsWith('download')) Object.assign(row, { installed: true, cachedBytes: row.diskMb * 1e6 })
        // Like semaje-stt: the first speaker model downloaded is the one in use.
        if (p.endsWith('activate') || !same.some(m => m.active)) {
          same.forEach(m => { m.active = m === row })
          if (backend === 'diarization') state.health = { ...state.health, stt: { ...state.health.stt, diarization: { model } } }
        }
        send(res, 200, { ok: true, backend, model })
      })
      return
    }
    if (p === '/api/auth/oidc/config') return send(res, 200, state.sso)
    if (p === '/api/auth/oidc/start') { res.writeHead(302, { Location: state.ssoRedirect }); return res.end() }
    if (p === '/api/auth/oidc/exchange') {
      let raw = ''
      req.on('data', c => { raw += c })
      req.on('end', () => {
        const { handoff } = JSON.parse(raw || '{}')
        if (!state.ssoHandoffs.delete(handoff)) return send(res, 401, { error: 'This sign-in has expired. Start again.' })
        send(res, 200, { accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh', user: { id: 'u-1', email: 'ada@example.test', displayName: 'Ada' } })
      })
      return
    }
    if (p === '/api/me') {
      if (!req.headers.authorization) return send(res, 401, { error: 'Unauthorized' })
      return send(res, 200, { principal: { userId: 'u-1', orgId: 'o-1', role: 'owner', scopes: [], via: 'jwt' } })
    }
    if (p === '/api/admin/llm' && req.method === 'GET') return send(res, 200, { config: state.llmConfig })
    if (p === '/api/admin/llm/providers') return send(res, 200, { providers: LLM_PROVIDERS })
    if (p === '/api/admin/llm' || p === '/api/admin/llm/models' || p === '/api/admin/llm/test') {
      let raw = ''
      req.on('data', c => { raw += c })
      req.on('end', () => {
        const body = JSON.parse(raw || '{}')
        if (p === '/api/admin/llm') { state.llmSaved.push(body); state.llmConfig = body; return send(res, 200, { config: body }) }
        if (p === '/api/admin/llm/models') return send(res, 200, state.llmDiscovery[body.adapter] || { status: 'unsupported', models: [], message: 'Claude Code picks its own model.' })
        const c = body.config
        return send(res, 200, { ...(state.llmTest[c.adapter] || { ok: true }), tested: { adapter: c.adapter, endpoint: c.endpoint ?? null, model: c.model } })
      })
      return
    }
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
