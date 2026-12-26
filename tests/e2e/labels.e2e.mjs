// Every label can be read: no text under 12px, no upper-case styling, and monospace only for real code.
// The screens are filled with data first, because most of the small labels only appear once rows exist.
// Needs Playwright (see ui.e2e.mjs).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createMockApi, HEALTH } from './mockApi.mjs'

const root = resolve(import.meta.dirname, '../..')
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || resolve(root, '../semaje-meeting-bot/node_modules/playwright/index.mjs')).href)
const shots = process.env.E2E_SCREENSHOTS || join(tmpdir(), 'semaje-web-e2e')
mkdirSync(shots, { recursive: true })
const mock = createMockApi()
let vite, browser, base

const at = '2026-12-20T09:00:00Z', later = s => new Date(Date.parse(at) + s * 1000).toISOString()
const OBSERVABILITY = {
  queue: { queued: 2, running: 1, succeeded: 41, failed: 3, workerSlots: 1, p95LatencySec: 74, averageLatencySec: 12, p95ProcessingSec: 380, averageProcessingSec: 95 },
  recentJobs: [
    { id: 'j1', status: 'succeeded', title: 'Quarterly planning with the field team', source: 'upload', attempts: 1, created_at: at, started_at: later(4), finished_at: later(75), processing_meta: { model: 'omniASR_CTC_300M_v2' } },
    { id: 'j2', status: 'running', title: 'Stand-up', source: 'meeting', attempts: 1, created_at: at, started_at: later(2), processing_meta: {} },
    { id: 'j3', status: 'failed', title: 'Interview 7', source: 'dictation', attempts: 3, created_at: at, started_at: later(700), finished_at: later(1360), processing_meta: { model: 'large-v3' } },
  ],
  failures: [{ count: 3, error: 'Audio could not be decoded', last_seen: at }],
  compute: [{ backend: 'faster-whisper', model: 'base', jobs: 38, realtimeFactor: 0.08, runtimeSec: 412 }],
  storage: { totalBytes: 9.4e9, sources: [{ source: 'upload', bytes: 7.1e9, blobs: 120 }, { source: 'dictation', bytes: 2.3e9, blobs: 1204 }] },
  modelCache: { models: [{ cachedBytes: 1.4e9 }] },
  quality: { averageConfidence: 0.91, diarizationCoverage: 0.64, transcripts: 41, timedSegments: 1903, lowConfidenceSegments: 88, wer: { average: 0.062, model: 'base', passed: true } },
}
const WORKSPACE = {
  members: [
    { id: 'm1', email: 'ada.long-address@field-office.example.test', display_name: 'Ada', role: 'owner', last_login_at: at },
    { id: 'm2', email: 'ben@example.test', role: 'member', last_login_at: null },
  ],
  workspaces: [{ id: 'w1', name: 'Field office', created_at: at }],
  retention: { enabled: true, default_days: 365, source_rules: { dictation: 30 }, delete_audio: true }, deployment: { strictLocal: true, encryptionKeyConfigured: true },
  auditEvents: [{ id: 'a1', created_at: at, action: 'transcript.exported', actor_email: 'ada@example.test', target_type: 'transcript', target_id: 't-1', ip_address: '192.168.1.20' }],
}

before(async () => {
  mock.state.health = HEALTH.bothEngines
  mock.state.observability = OBSERVABILITY
  mock.state.workspace = WORKSPACE
  mock.state.apiKeys = [{ id: 'k1', name: 'Laptop helper', key_prefix: 'mock1', scopes: ['transcripts:read', 'transcripts:write'], created_at: at, last_used_at: null }]
  mock.state.transcripts = [{ id: 't-1', title: 'Field notes', text: 'It gets written down, word by word.', language: 'en', source: 'upload', task: 'transcribe', duration_sec: 840, created_at: at, tags: ['field'],
    segments: [{ start: 0, end: 4.2, text: 'It gets written down, word by word.', speaker: 'Speaker 1', confidence: 0.93 }, { start: 4.2, end: 9, text: 'Then it is searched.', speaker: 'Speaker 2', confidence: 0.41 }] }]
  process.env.SEMAJE_API_URL = `http://127.0.0.1:${await mock.start()}`
  const { createServer } = await import(pathToFileURL(resolve(root, 'node_modules/vite/dist/node/index.js')).href)
  vite = await createServer({ root, configFile: resolve(root, 'vite.config.js'), logLevel: 'error', server: { port: 0, host: '127.0.0.1' } })
  await vite.listen(); base = vite.resolvedUrls.local[0].replace(/\/$/, '')
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
})
after(async () => { await browser?.close(); await vite?.close(); await mock.stop() })

// [name, path, text that proves the data arrived, tab to open first]
const SCREENS = [
  ['home', '/'], ['library', '/library', 'Field notes'], ['meetings', '/meetings'], ['transcript', '/t/t-1', 'Field notes'], ['share', '/share/t-1', 'word by word'],
  ['onboarding', '/onboarding'], ['join', '/join'], ['models', '/settings/models', 'Whisper base'], ['speakers', '/settings/models?engine=diarization', 'WeSpeaker CAM++'], ['ai', '/settings/intelligence', 'Ollama'], ['keys', '/settings/api-keys', 'Laptop helper'],
  ['integrations', '/settings/integrations'], ['activity', '/settings/observability', 'Interview 7'], ['people', '/settings/platform', 'Field office'],
  ['retention', '/settings/platform', 'Keep recordings for', 1], ['audit', '/settings/platform', 'transcript.exported', 2], ['recovery', '/settings/platform', 'Encryption posture', 3],
]

for (const width of [1280, 390]) {
  test(`labels are readable on every screen at ${width}px`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 1100 } }), bad = []
    try {
      await Promise.all(SCREENS.map(async ([name, path, proof, tab]) => {
        const page = await context.newPage(); page.setDefaultTimeout(10000)
        await page.goto(base + path)
        await page.locator('h1').waitFor()
        if (tab) await page.locator('.admin-tabbar button').nth(tab).click()
        if (proof) await page.getByText(proof).first().waitFor()
        await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true }))
        await page.waitForTimeout(500)
        const found = await page.evaluate(() => {
          const out = new Set()
          for (const el of document.querySelectorAll('body *')) {
            const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim() || el.placeholder
            if (!own || el.closest('option, script, style, svg') || !el.getClientRects().length) continue
            const s = getComputedStyle(el), why = []
            if (parseFloat(s.fontSize) < 12) why.push(s.fontSize)
            if (s.textTransform === 'uppercase') why.push('upper case')
            if (/mono/i.test(s.fontFamily) && !el.closest('code, pre, .invite-token')) why.push('monospace')
            if (why.length) out.add(`${el.tagName.toLowerCase()}.${el.className || el.parentElement.className} "${own.slice(0, 30)}": ${why.join(', ')}`)
          }
          const over = document.documentElement.scrollWidth - document.documentElement.clientWidth
          if (over > 1) out.add(`page overflows by ${over}px`)
          return [...out]
        })
        bad.push(...found.map(f => `${name}: ${f}`))
        await page.screenshot({ path: join(shots, `labels-${name}-${width}.png`), fullPage: true })
        await page.close()
      }))
    } finally { await context.close() }
    assert.deepEqual(bad.sort(), [])
  })
}
