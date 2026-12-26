// Rendered UI tests: a real Vite dev server + headless Chromium against a mock API
// that can be healthy, degraded, or not running at all (a refused port).
//
//   npm run test:e2e
//
// Playwright is not a dependency of this repo. Point PLAYWRIGHT_MODULE at an installed
// copy (default: the sibling semaje-meeting-bot checkout) and PLAYWRIGHT_BROWSERS_PATH at
// its browsers. Screenshots go to E2E_SCREENSHOTS (default: os tmpdir).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createMockApi, HEALTH } from './mockApi.mjs'

const root = resolve(import.meta.dirname, '../..')
const pwPath = process.env.PLAYWRIGHT_MODULE || resolve(root, '../semaje-meeting-bot/node_modules/playwright/index.mjs')
const { chromium } = await import(pathToFileURL(pwPath).href)
const shots = process.env.E2E_SCREENSHOTS || join(tmpdir(), 'semaje-web-e2e')
mkdirSync(shots, { recursive: true })

const mock = createMockApi()
let vite, browser, base, apiPort

before(async () => {
  apiPort = await mock.start()
  process.env.SEMAJE_API_URL = `http://127.0.0.1:${apiPort}`
  const { createServer } = await import(pathToFileURL(resolve(root, 'node_modules/vite/dist/node/index.js')).href)
  vite = await createServer({ root, configFile: resolve(root, 'vite.config.js'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', strictPort: false } })
  await vite.listen()
  base = vite.resolvedUrls.local[0].replace(/\/$/, '')
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
})

after(async () => {
  await browser?.close()
  await vite?.close()
  await mock.stop()
})

/** Open a page, collecting uncaught errors and failed stylesheet loads. */
async function open(path, { width = 1280, height = 900 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: 'light' })
  // Skip the theme flash and onboarding; behave like a returning single user.
  await context.addInitScript(() => localStorage.setItem('theme', 'light'))
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', error => problems.push(`pageerror: ${error.message}`))
  page.on('requestfailed', req => { if (req.resourceType() === 'stylesheet') problems.push(`css failed: ${req.url()}`) })
  await page.goto(base + path)
  return { page, problems, close: () => context.close() }
}

async function assertStyled(page) {
  const nav = await page.locator('.site-nav').evaluate(el => getComputedStyle(el).display)
  assert.equal(nav, 'flex', 'app.css not applied: nav is not a flex row')
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily)
  assert.match(font, /system-ui|-apple-system/, `unexpected body font: ${font}`)
}

/** Every visible button and link needs a name a screen reader can say. */
async function assertNamedControls(page) {
  const unnamed = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=combobox]')]
    .filter(el => el.offsetParent !== null && el.getAttribute('aria-hidden') !== 'true')
    .filter(el => {
      const label = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title
        || (el.labels && el.labels.length) || el.textContent.trim() || el.getAttribute('placeholder')
      return !label
    })
    .map(el => el.outerHTML.slice(0, 120)))
  assert.deepEqual(unnamed, [], 'controls without an accessible name')
}

async function shot(page, name) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }) }

// ── Offline: the API port is closed ───────────────────────────────────────

test('offline: Transcribe renders, says the server is unreachable, and blocks uploads', async () => {
  await mock.stop()
  for (const [label, size] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const { page, problems, close } = await open('/', size)
    await page.getByRole('alert').filter({ hasText: "Can't reach the Semaje server" }).waitFor()
    assert.equal(await page.locator('.status-pill').innerText(), 'Server offline')
    // The dev proxy names the address it tried, so a port mismatch is obvious.
    assert.match(await page.locator('.notice-hint').innerText(), new RegExp(`127\\.0\\.0\\.1:${apiPort}`))
    // Language list: an error with retry, never a spinner forever or "auto-detect still works".
    await page.getByText("The language list can't load while the server is offline.").waitFor()
    assert.equal(await page.getByText('Loading the language list…').count(), 0)
    const body = await page.locator('body').innerText()
    assert.doesNotMatch(body, /auto-detect still works|Local intake online|Self-host ready|1,600\+|api_unreachable/i)
    assert.equal(await page.getByRole('button', { name: 'Choose a recording' }).isDisabled(), true)
    await page.getByText('Transcribing needs the Semaje server, and it is offline right now.').waitFor()
    await page.getByText("Recent transcriptions can't load while the server is offline.").waitFor()
    // One retry control (the banner), not one per card.
    assert.equal(await page.getByRole('button', { name: 'Try again' }).count(), 1)
    await assertStyled(page)
    await assertNamedControls(page)
    if (label === 'mobile') {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      assert.ok(overflow <= 1, `horizontal overflow on mobile: ${overflow}px`)
    }
    await shot(page, `offline-transcribe-${label}`)
    assert.deepEqual(problems, [])
    await close()
  }
})

test('offline: More options never shows a raw error code', async () => {
  const { page, problems, close } = await open('/')
  await page.locator('.status-pill', { hasText: 'Server offline' }).waitFor()
  await page.getByText('More options').click()
  await page.getByText("The list of output types can't load while the server is offline.").waitFor()
  const body = await page.locator('body').innerText()
  assert.doesNotMatch(body, /api_unreachable|Server error \d|\b50[234]\b/)
  // The banner is the one place to retry.
  assert.equal(await page.getByRole('button', { name: 'Try again' }).count(), 1)
  await shot(page, 'offline-more-options-desktop')
  assert.deepEqual(problems, [])
  await close()
})

test('offline: Library shows a load error, not an empty library, and disables search', async () => {
  for (const [label, size] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const { page, problems, close } = await open('/library', size)
    await page.getByText("Your transcripts can't load while the server is offline.").waitFor()
    assert.equal(await page.getByText('Your Library is empty').count(), 0)
    assert.equal(await page.getByText('No transcripts match').count(), 0)
    assert.equal(await page.getByRole('searchbox', { name: 'Search transcripts' }).isDisabled(), true)
    // Ask is folded away and cannot be submitted.
    assert.equal(await page.locator('.ask-panel').getAttribute('open'), null)
    await page.locator('.ask-panel > summary').click()
    assert.equal(await page.getByRole('button', { name: 'Ask', exact: true }).isDisabled(), true)
    await assertStyled(page)
    await assertNamedControls(page)
    await shot(page, `offline-library-${label}`)
    assert.deepEqual(problems, [])
    await close()
  }
})

test('offline: Meetings explains the outage instead of a blank or empty notebook', async () => {
  const { page, problems, close } = await open('/meetings')
  await page.getByText("Meeting transcripts can't load while the server is offline.").waitFor()
  await page.getByText("The meeting bot can't be checked or invited while the server is offline.").waitFor()
  assert.equal(await page.getByText('No meeting transcripts yet').count(), 0)
  assert.equal(await page.getByRole('searchbox', { name: 'Search meetings' }).isDisabled(), true)
  assert.equal(await page.getByText(/^(Sales|Customer calls|Research)$/).count(), 0, 'decorative channel filters are gone')
  await assertNamedControls(page)
  await shot(page, 'offline-meetings-desktop')
  assert.deepEqual(problems, [])
  await close()
})

test('offline: Settings shows a load error and no fake member count or live forms', async () => {
  const { page, problems, close } = await open('/settings/platform')
  await page.getByText("Workspace settings can't load while the server is offline.").waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Settings', level: 1 }).count(), 1)
  assert.equal(await page.getByText('Operations console').count(), 0)
  assert.equal(await page.getByRole('textbox', { name: 'Email to invite' }).count(), 0)
  await assertNamedControls(page)
  await shot(page, 'offline-settings-desktop')
  assert.deepEqual(problems, [])
  await close()
})

test('offline: other routes render without crashing', async () => {
  for (const path of ['/settings/models', '/settings/intelligence', '/settings/api-keys', '/settings/integrations', '/settings/observability', '/onboarding']) {
    const { page, problems, close } = await open(path)
    await page.locator('.status-pill', { hasText: 'Server offline' }).waitFor()
    await page.waitForTimeout(300)
    assert.equal(await page.getByText('This screen hit a problem').count(), 0, `${path} crashed`)
    assert.deepEqual(problems, [], path)
    await close()
  }
})

// ── Degraded and healthy: the API answers ─────────────────────────────────

test('recovers on its own when the server comes back', async () => {
  const { page, problems, close } = await open('/')
  await page.locator('.status-pill', { hasText: 'Server offline' }).waitFor()
  await mock.start(apiPort)
  await page.getByRole('button', { name: 'Try again' }).first().click()
  await page.locator('.status-pill', { hasText: 'Ready' }).waitFor()
  assert.equal(await page.getByText("Can't reach the Semaje server").count(), 0)
  // The screen reloads what failed, without another click.
  await page.getByRole('combobox', { name: 'Language spoken' }).waitFor()
  await page.getByText('Nothing here yet').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Choose a recording' }).isDisabled(), false)
  assert.deepEqual(problems, [])
  await close()
})

test('healthy, Whisper only: counts are honest and a language with no engine cannot be uploaded', async () => {
  mock.state.health = HEALTH.whisperOnly
  const { page, problems, close } = await open('/')
  await page.locator('.status-pill', { hasText: 'Ready' }).waitFor()
  assert.match(await page.locator('.status-pill').getAttribute('title'), /Whisper \(base\).*Read-aloud is not available/)
  await page.getByText(/Speech recognition is set up for 2 of 1,693 listed languages on this server\. Accuracy varies by language and has been measured for only a few\./).waitFor()
  assert.equal(await page.getByText(/can be transcribed/).count(), 0, 'no route is described as proven transcription')
  const choose = page.getByRole('button', { name: 'Choose a recording' })
  assert.equal(await choose.isDisabled(), false)

  // Keyboard-only: type, arrow, Enter.
  const combo = page.getByRole('combobox', { name: 'Language spoken' })
  await combo.focus()
  await combo.fill('gikuyu')
  await page.keyboard.press('Enter')
  await page.getByText(/Kikuyu is in the language list, but this server has no speech engine installed for it/).waitFor()
  assert.equal(await choose.isDisabled(), true)
  await page.getByText("This server can't transcribe Kikuyu yet: no speech engine for it is installed.").waitFor()
  await shot(page, 'healthy-kikuyu-unavailable-desktop')

  await combo.focus()
  await combo.fill('kiswahili')
  await page.keyboard.press('Enter')
  await page.getByText('Transcribed with Whisper.').waitFor()
  assert.equal(await choose.isDisabled(), false)
  // Only installed engines are offered.
  await page.getByText('More options').click()
  assert.equal(await page.getByText('Omnilingual').count(), 0)
  await assertStyled(page)
  await assertNamedControls(page)
  await shot(page, 'healthy-transcribe-desktop')
  assert.deepEqual(problems, [])
  await close()
})

test('degraded: speech engine down shows a warning but still allows queuing', async () => {
  mock.state.health = HEALTH.speechOffline
  const { page, problems, close } = await open('/', { width: 390, height: 844 })
  await page.locator('.status-pill', { hasText: 'Speech engine offline' }).waitFor()
  await page.getByText(/speech recognition service is not answering/).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Choose a recording' }).isDisabled(), false)
  await shot(page, 'degraded-speech-offline-mobile')
  assert.deepEqual(problems, [])
  await close()
  mock.state.health = HEALTH.whisperOnly
})

test('healthy: an empty Library says so and points to Transcribe; a search with no hits says that instead', async () => {
  mock.state.transcripts = []
  const { page, problems, close } = await open('/library')
  await page.getByText('Your Library is empty').waitFor()
  assert.equal(await page.getByRole('link', { name: 'Transcribe a recording' }).count(), 1)
  assert.equal(await page.getByRole('searchbox', { name: 'Search transcripts' }).isDisabled(), false)
  await page.getByRole('searchbox', { name: 'Search transcripts' }).fill('budget')
  await page.getByText('No transcripts match').waitFor()
  assert.equal(await page.getByText('Your Library is empty').count(), 0)
  await shot(page, 'healthy-library-empty-desktop')
  assert.deepEqual(problems, [])
  await close()
})

// ── Interrupted uploads: what the page may and may not claim ──────────────

async function pickFile(page) {
  await page.locator('input[type=file]').setInputFiles({ name: 'sample.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(2048) })
}

test('connection drops before the server acknowledges the upload: "may not have been saved"', async () => {
  mock.state.ingest = 'drop'
  const { page, problems, close } = await open('/')
  await page.locator('.status-pill', { hasText: 'Ready' }).waitFor()
  await pickFile(page)
  await page.getByText(/never confirmed it received the recording, so it may not have been saved/).waitFor()
  assert.equal(await page.getByText(/accepted this recording/).count(), 0)
  assert.equal(await page.getByText(/safe/i).count(), 0)
  assert.deepEqual(problems, [])
  await close()
  mock.state.ingest = 'accept'
})

test('connection drops after the server accepted a job: last known state, no promise', { timeout: 120_000 }, async () => {
  mock.state.jobPoll = 'down'
  const { page, problems, close } = await open('/')
  await page.locator('.status-pill', { hasText: 'Ready' }).waitFor()
  await pickFile(page)
  // 5 retries with backoff (2+4+8+16+32 s) before giving up.
  await page.getByText(/The server accepted this recording, then the connection dropped. Its last known state was "transcribing · 40%"/).waitFor({ timeout: 90_000 })
  assert.equal(await page.getByText(/safe|will finish/i).count(), 0)
  await shot(page, 'job-connection-lost-desktop')
  assert.deepEqual(problems, [])
  await close()
  mock.state.jobPoll = 'normal'
})

test('API keys: a blank name is explained in place, nothing is sent, and a double click creates one key', async () => {
  mock.state.health = HEALTH.whisperOnly
  mock.state.apiKeys = []
  const { page, problems, close } = await open('/settings/api-keys')
  try {
    const nameInput = page.getByLabel(/Name/)
    await nameInput.waitFor()
    assert.equal(await nameInput.getAttribute('aria-required'), 'true', 'required is announced')
    const posts = () => mock.state.requests.filter(r => r === 'POST /api/api-keys').length
    const before = posts()
    await page.getByRole('button', { name: 'Create key' }).click()
    const alert = page.getByRole('alert').filter({ hasText: 'Give the key a name' })
    await alert.waitFor()
    assert.equal(await nameInput.getAttribute('aria-invalid'), 'true')
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'api-key-name', 'focus moves to the field')
    await nameInput.fill('   ')
    await page.getByRole('button', { name: 'Create key' }).click()
    await alert.waitFor()
    assert.equal(posts(), before, 'blank and whitespace names never reach the server')

    mock.state.apiKeyCreateDelayMs = 600
    await nameInput.fill('Nightly export')
    await page.getByRole('button', { name: 'Create key' }).dblclick()
    await page.getByText('Nightly export was created').waitFor()
    assert.equal(posts(), before + 1, 'double click creates exactly one key')
    assert.match(await page.getByTestId('new-api-key').innerText(), /^smj_mock1_/)
    await page.getByRole('heading', { name: 'Existing keys' }).waitFor()
    await page.getByText('never used').waitFor()

    await page.getByRole('button', { name: 'Revoke key Nightly export' }).click()
    await page.getByText('Anything using it stops working').waitFor()
    assert.equal(mock.state.apiKeys.length, 1, 'nothing is revoked before confirming')
    await page.getByRole('button', { name: 'Revoke', exact: true }).click()
    await page.getByText('No keys yet.').waitFor()

    mock.state.apiKeyCreateDelayMs = 0
    mock.state.apiKeyCreateFail = { status: 403, body: { error: 'Your role (member) cannot do this; it needs admin or higher.' } }
    await nameInput.fill('Should fail')
    await page.getByRole('button', { name: 'Create key' }).click()
    await page.getByRole('alert').filter({ hasText: 'needs admin or higher' }).waitFor()
    await page.screenshot({ path: join(shots, 'api-keys-desktop.png'), fullPage: true })
    assert.deepEqual(problems, [])
  } finally { mock.state.apiKeyCreateFail = null; await close() }
})

test('API keys: usable at phone width (no horizontal scroll, controls reachable)', async () => {
  mock.state.apiKeys = [{ id: 'key-9', name: 'Phone check', key_prefix: 'mock9', scopes: ['read'], created_at: new Date().toISOString(), last_used_at: null }]
  const { page, problems, close } = await open('/settings/api-keys', { width: 375, height: 812 })
  try {
    await page.getByRole('button', { name: 'Create key' }).waitFor()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `horizontal overflow ${overflow}px`)
    await page.getByRole('button', { name: 'Revoke key Phone check' }).waitFor()
    await page.screenshot({ path: join(shots, 'api-keys-mobile.png'), fullPage: true })
    assert.deepEqual(problems, [])
  } finally { await close() }
})

test('Settings: every section shows the section list, marks the current one, and links straight to the others', async () => {
  mock.state.health = HEALTH.whisperOnly
  const sections = [
    ['/settings/platform', 'Workspace'], ['/settings/models', 'Speech models'], ['/settings/intelligence', 'Local AI'],
    ['/settings/api-keys', 'API keys'], ['/settings/integrations', 'Integrations'], ['/settings/observability', 'Activity and logs'],
  ]
  const { page, problems, close } = await open('/settings/api-keys')
  try {
    for (const [path, label] of sections) {
      const nav = page.getByRole('navigation', { name: 'Settings sections' })
      await nav.getByRole('link', { name: label }).click()
      await page.waitForURL(`**${path}`)
      const current = nav.locator('[aria-current="page"]')
      assert.equal(await current.count(), 1, `${path}: one current section`)
      assert.equal((await current.innerText()).trim(), label)
      assert.equal(await nav.getByRole('link').count(), sections.length, `${path}: all sections listed`)
    }
    assert.deepEqual(problems, [])
  } finally { await close() }
})

test('Settings: the section list fits a phone (scrolls sideways inside itself, not the page)', async () => {
  const { page, problems, close } = await open('/settings/models', { width: 375, height: 812 })
  try {
    await page.getByRole('navigation', { name: 'Settings sections' }).waitFor()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `page overflows by ${overflow}px`)
    await page.getByRole('link', { name: 'Activity and logs' }).click()
    await page.waitForURL('**/settings/observability')
    await page.screenshot({ path: join(shots, 'settings-nav-mobile.png') })
    assert.deepEqual(problems, [])
  } finally { await close() }
})

test('Integrations: plain wording, truthful blocked states, validation in place, remove asks first', async () => {
  const base = mock.state.integrations
  const { page, problems, close } = await open('/settings/integrations')
  try {
    // Local-only mode: the form is disabled and says why.
    mock.state.integrations = { ...base, strictLocal: true, webhookSigning: false, adapters: { ...base.adapters, local: true } }
    await page.reload()
    await page.getByText('Local-only mode is on').waitFor()
    assert.equal(await page.getByRole('button', { name: 'Add webhook' }).isDisabled(), true)
    await page.getByText('Off (local-only mode)').first().waitFor()
    // No signing secret: disabled, names the setting.
    mock.state.integrations = { ...base, strictLocal: false, webhookSigning: false }
    await page.reload()
    await page.getByText('Webhooks are off until the server has a signing secret').waitFor()
    assert.equal(await page.getByRole('button', { name: 'Add webhook' }).isDisabled(), true)
    // Ready: blank name and bad URL are explained; nothing is sent.
    mock.state.integrations = { ...base, webhooks: [{ id: 'wh-old', name: 'Legacy', url: 'not a url', events: ['job.failed'], created_at: new Date().toISOString() }] }
    await page.reload()
    await page.getByText('Legacy').waitFor() // a malformed stored address does not crash the page
    assert.equal(await page.getByText('Folder on the server', { exact: true }).count(), 1)
    assert.equal(await page.getByText('Connected', { exact: true }).count(), 1)
    const posts = () => mock.state.requests.filter(r => r === 'POST /api/integrations/webhooks').length
    const before = posts()
    await page.getByRole('button', { name: 'Add webhook' }).click()
    await page.getByRole('alert').filter({ hasText: 'Give the webhook a name' }).waitFor()
    await page.getByLabel(/^Name/).fill('n8n')
    await page.getByLabel(/^Address/).fill('automation.local/hook')
    await page.getByRole('button', { name: 'Add webhook' }).click()
    await page.getByRole('alert').filter({ hasText: 'full web address' }).waitFor()
    assert.equal(posts(), before)
    await page.getByLabel(/^Address/).fill('http://automation.local/hook')
    await page.getByRole('button', { name: 'Add webhook' }).click()
    await page.getByText('automation.local', { exact: true }).waitFor()
    assert.equal(posts(), before + 1)
    await page.getByRole('button', { name: 'Remove webhook n8n' }).click()
    await page.getByText('Stop sending events here?').waitFor()
    assert.equal(mock.state.integrations.webhooks.length, 2, 'not removed before confirming')
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await page.waitForFunction(() => !document.body.innerText.includes('automation.local'))
    assert.equal(await page.getByText('Routing board').count(), 0)
    await page.screenshot({ path: join(shots, 'integrations-desktop.png'), fullPage: true })
    assert.deepEqual(problems, [])
  } finally { mock.state.integrations = base; await close() }
})

test('Local AI: a failed test belongs to its route and disappears when the route changes', async () => {
  mock.state.llmConfig = { ...mock.state.llmConfig, adapter: 'ollama', endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5:3b' }
  const { page, problems, close } = await open('/settings/intelligence')
  try {
    // Discovery ran on load: installed models are offered.
    const model = page.getByLabel('Model', { exact: true })
    await page.getByText('2 models installed.').waitFor()
    assert.equal(await model.inputValue(), 'qwen2.5:3b')
    await page.getByRole('button', { name: 'Test this route' }).click()
    const result = page.getByTestId('llm-test-result')
    await result.getByText('This route did not answer').waitFor()
    await result.getByText('try pulling it first').waitFor()
    // The reported bug: the Ollama error stayed on screen after switching to an unsaved route.
    await page.getByRole('radio', { name: /llama\.cpp/ }).check()
    await page.waitForFunction(() => !document.querySelector('[data-testid="llm-test-result"]').innerText.includes('try pulling'))
    await page.getByText('The last test was for a different route').waitFor()
    await page.getByText('Nothing answered at http://127.0.0.1:8081').waitFor({ state: 'hidden' }).catch(() => {})
    await page.getByRole('button', { name: 'Find models' }).click()
    await page.getByText('Nothing answered at http://127.0.0.1:8081').waitFor()
    // Manual fallback: no list, a text field; an empty model is explained before any request.
    const tests = () => mock.state.requests.filter(r => r === 'POST /api/admin/llm/test').length
    const before = tests()
    await page.getByRole('button', { name: 'Test this route' }).click()
    await page.getByRole('alert').filter({ hasText: 'Choose or type a model.' }).waitFor()
    assert.equal(tests(), before)
    await page.getByLabel('Model', { exact: true }).fill('gemma-3-4b')
    await page.getByRole('button', { name: 'Test this route' }).click()
    await result.getByText('This route answered').waitFor()
    await page.getByText('Unsaved changes').waitFor()
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByRole('button', { name: 'Saved' }).waitFor()
    assert.deepEqual(
      (({ adapter, endpoint, model }) => ({ adapter, endpoint, model }))(mock.state.llmSaved.at(-1)),
      { adapter: 'llama-cpp', endpoint: 'http://127.0.0.1:8081', model: 'gemma-3-4b' },
    )
    await page.screenshot({ path: join(shots, 'local-ai-desktop.png'), fullPage: true })
    assert.deepEqual(problems, [])
  } finally { await close() }
})

test('Local AI: hosted services are listed as not available, with no key field; empty Ollama offers manual entry', async () => {
  mock.state.llmConfig = { ...mock.state.llmConfig, adapter: 'ollama', endpoint: 'http://127.0.0.1:11434', model: '' }
  const saved = mock.state.llmDiscovery.ollama
  mock.state.llmDiscovery.ollama = { status: 'empty', models: [], message: 'Ollama is running but has no models installed. An operator can install one, or type a model name below.' }
  const { page, problems, close } = await open('/settings/intelligence', { width: 390, height: 844 })
  try {
    await page.getByText('has no models installed').waitFor()
    assert.equal(await page.getByLabel('Model', { exact: true }).evaluate(el => el.tagName), 'INPUT', 'manual entry when nothing is installed')
    const hosted = page.getByRole('region', { name: 'Hosted AI services' })
    await hosted.getByText('OpenAI', { exact: true }).waitFor()
    assert.equal(await hosted.getByText('Not available').count(), 2)
    assert.equal(await hosted.locator('input, select, textarea').count(), 0, 'no API key field anywhere')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `horizontal overflow ${overflow}px`)
    await page.screenshot({ path: join(shots, 'local-ai-mobile.png'), fullPage: true })
    assert.deepEqual(problems, [])
  } finally { mock.state.llmDiscovery.ollama = saved; await close() }
})

test('Speech models: an active, ready model is never shown as "not cached"; accuracy is qualified by evidence', async () => {
  mock.state.health = HEALTH.bothEngines
  const { page, problems, close } = await open('/settings/models')
  try {
    await page.getByRole('button', { name: 'Omnilingual ASR' }).click()
    const ctc = page.locator('article[data-state]').filter({ hasText: 'Omnilingual CTC 300M' })
    await ctc.getByText('In use, ready').waitFor()
    await ctc.getByText('size not reported').waitFor()
    assert.equal(await page.getByText('not cached').count(), 0)
    await ctc.getByText('Swahili CER 4.9%').waitFor()
    const llm = page.locator('article[data-state]').filter({ hasText: 'Omnilingual LLM 1B' })
    await llm.getByText('Downloaded', { exact: true }).waitFor()
    await llm.getByText('Not measured here').waitFor()
    assert.equal(await page.getByText('1,600 languages listed', { exact: true }).count(), 2)
    assert.equal(await page.getByText('1,600+').count(), 0, 'no unqualified 1,600+ claim')
    // Delete asks first; nothing is sent until confirmed.
    await llm.getByRole('button', { name: 'Delete Omnilingual LLM 1B' }).click()
    await llm.getByText('Delete its files?').waitFor()
    assert.equal(mock.state.requests.filter(r => r.startsWith('DELETE /api/admin/stt')).length, 0)
    await llm.getByRole('button', { name: 'Cancel' }).click()

    await page.getByRole('button', { name: 'Whisper', exact: true }).click()
    const large = page.locator('article[data-state]').filter({ hasText: 'Whisper large-v3' })
    await large.getByText('Not downloaded').waitFor()
    await large.getByText('Not measured here').waitFor()
    await large.getByText(/authors rank it "highest"/).waitFor()
    await page.locator('article[data-state]').filter({ hasText: 'Whisper base' }).getByText('English CER 2.8%').waitFor()
    await page.screenshot({ path: join(shots, 'speech-models-desktop.png'), fullPage: true })
    assert.deepEqual(problems, [])
  } finally { await close() }
})

test('Speech models: selected but the engine is not ready says so (phone width)', async () => {
  mock.state.health = HEALTH.whisperOnly // omnilingual engine not reported ready
  const { page, problems, close } = await open('/settings/models', { width: 390, height: 844 })
  try {
    await page.getByRole('button', { name: 'Omnilingual ASR' }).click()
    const ctc = page.locator('article[data-state]').filter({ hasText: 'Omnilingual CTC 300M' })
    await ctc.getByText('Selected, not ready').waitFor()
    assert.equal(await ctc.getAttribute('data-state'), 'selected-not-loaded')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `horizontal overflow ${overflow}px`)
    await page.screenshot({ path: join(shots, 'speech-models-mobile.png'), fullPage: true })
    assert.deepEqual(problems, [])
  } finally { mock.state.health = HEALTH.whisperOnly; await close() }
})

test('Speech models: a single-language model downloads in the background and works next to the general one', async () => {
  const before = structuredClone(mock.state.sttRuntime)
  mock.state.health = HEALTH.bothEngines
  mock.state.sttBackground = true
  const stored = () => mock.state.sttRuntime.models.find(m => m.id === 'base.en')
  const { page, problems, close } = await open('/settings/models')
  try {
    await page.getByRole('heading', { name: 'English only' }).waitFor()
    await page.getByRole('heading', { name: 'Any language' }).waitFor()
    const row = page.locator('article[data-state]').filter({ hasText: 'Base English' })
    const general = page.locator('article[data-state]').filter({ hasText: 'Whisper base' })
    await row.getByRole('button', { name: 'Download Base English' }).click()
    await row.getByText('Downloading 40%').waitFor()
    await page.reload()
    await row.getByText('Downloading 40%').waitFor() // still known after leaving the page
    await shot(page, 'models-downloading')
    stored().download = { state: 'failed', error: 'Downloads are switched off on this server', doneBytes: 0, totalBytes: 1 }
    await row.getByText('Download failed: Downloads are switched off').waitFor({ timeout: 4000 })
    await row.getByRole('button', { name: 'Download Base English' }).click()
    Object.assign(stored(), { download: null, installed: true, cachedBytes: 148e6 })
    await row.getByRole('button', { name: 'Use' }).click({ timeout: 4000 })
    await row.getByText('In use for English').waitFor()
    await general.getByText('In use, ready').waitFor()
    await assertNamedControls(page)
    await shot(page, 'models-english')
    await row.getByRole('button', { name: 'Stop using Base English' }).click()
    await row.getByText('Downloaded', { exact: true }).waitFor()
    assert.deepEqual(problems, [])
  } finally { mock.state.sttRuntime = before; mock.state.sttBackground = false; mock.state.health = HEALTH.whisperOnly; await close() }
})

test('Speaker labels: without a model the app says so, a download turns them on, and the number of people is sent', async () => {
  const before = structuredClone(mock.state.sttRuntime)
  mock.state.health = { ...HEALTH.bothEngines, stt: { ...HEALTH.bothEngines.stt, diarization: null } }
  const { page, problems, close } = await open('/')
  try {
    await page.getByText('More options').click()
    await page.getByText("can't tell speakers apart yet").waitFor()
    assert.equal(await page.getByLabel('How many people speak?').count(), 0)
    await shot(page, 'speaker-labels-off')
    await page.getByRole('link', { name: 'Download a speaker model' }).click()

    const row = page.locator('article[data-state]').filter({ hasText: 'WeSpeaker CAM++' })
    await row.getByText('recommended').waitFor()
    await row.getByText('6 of 6 test conversations').waitFor()
    await page.locator('article[data-state]').filter({ hasText: 'TitaNet' }).getByText('Not measured here').waitFor()
    await row.getByRole('button', { name: 'Download WeSpeaker CAM++' }).click()
    await row.getByText('In use', { exact: true }).waitFor()
    const other = page.locator('article[data-state]').filter({ hasText: 'TitaNet' })
    await other.getByRole('button', { name: 'Download NVIDIA TitaNet Large' }).click()
    await other.getByRole('button', { name: 'Use' }).waitFor()
    await assertNamedControls(page)
    await shot(page, 'speaker-models')

    await page.getByRole('link', { name: 'Transcribe', exact: true }).first().click()
    await page.getByText('More options').click()
    await page.getByLabel('How many people speak?').selectOption('3', { timeout: 3000 }) // at once, not at the next 30 s check
    await shot(page, 'speaker-labels-on')
    await page.locator('input[type=file]').setInputFiles({ name: 'talk.wav', mimeType: 'audio/wav', buffer: Buffer.from('RIFF') })
    await page.waitForFunction(() => /transcrib|waiting/i.test(document.body.innerText))
    for (let i = 0; i < 40 && !/speakerCount/.test(mock.state.lastIngest || ''); i++) await page.waitForTimeout(100)
    assert.match(mock.state.lastIngest, /"speakerCount":3/)
    assert.deepEqual(problems, [])
  } finally { mock.state.sttRuntime = before; mock.state.health = HEALTH.whisperOnly; mock.state.jobs = []; await close() }
})

test('Speaker labels: an older server that does not report them shows neither a warning nor the control', async () => {
  mock.state.health = HEALTH.bothEngines
  const { page, close } = await open('/', { width: 390, height: 844 })
  try {
    await page.getByText('More options').click()
    await page.getByText('Speaker labels').waitFor()
    assert.equal(await page.getByText("can't tell speakers apart").count(), 0)
    assert.equal(await page.getByLabel('How many people speak?').count(), 0)
  } finally { mock.state.health = HEALTH.whisperOnly; await close() }
})
