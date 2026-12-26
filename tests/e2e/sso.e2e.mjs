// Rendered sign-in tests in team mode (the mock API reports mode local-db; the app reads it at runtime): the single sign-on button, the
// /login/callback hand-off, and failure states. The API and identity provider are mocked here; the
// real API ↔ provider flow is covered by semaje services/api/tests-pg/oidc.pg.test.ts.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createMockApi } from './mockApi.mjs'

const root = resolve(import.meta.dirname, '../..')
const pwPath = process.env.PLAYWRIGHT_MODULE || resolve(root, '../semaje-meeting-bot/node_modules/playwright/index.mjs')
const { chromium } = await import(pathToFileURL(pwPath).href)
const shots = process.env.E2E_SCREENSHOTS || join(tmpdir(), 'semaje-web-e2e')
mkdirSync(shots, { recursive: true })
const mock = createMockApi()
let vite, browser, base

before(async () => {
  const port = await mock.start()
  process.env.SEMAJE_API_URL = `http://127.0.0.1:${port}`
  mock.state.health = { ...mock.state.health, mode: 'local-db' }
  const { createServer } = await import(pathToFileURL(resolve(root, 'node_modules/vite/dist/node/index.js')).href)
  vite = await createServer({ root, configFile: resolve(root, 'vite.config.js'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', strictPort: false } })
  await vite.listen()
  base = vite.resolvedUrls.local[0].replace(/\/$/, '')
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
})
after(async () => { await browser?.close(); await vite?.close(); await mock.stop() })

async function open(path, { width = 1280, height = 900 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: 'light' })
  await context.addInitScript(() => { if (location.protocol === 'about:') return; localStorage.setItem('theme', 'light'); localStorage.setItem('semaje_onboarding', JSON.stringify({ completed: true })) })
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', e => problems.push(`pageerror: ${e.message}`))
  await page.goto(base + path)
  return { page, context, problems, close: () => context.close() }
}

test('sign in with SSO: button → provider → callback → signed in at the requested page, fragment cleared, hand-off used once', async () => {
  mock.state.ssoHandoffs = new Set(['h-1'])
  const { page, context, problems, close } = await open('/login')
  try {
    const button = page.getByRole('link', { name: 'Sign in with Example SSO' })
    await button.waitFor()
    assert.match(await button.getAttribute('href'), /^\/api\/auth\/oidc\/start\?return=/)
    await page.getByLabel('Email', { exact: true }).waitFor() // password sign-in also offered (passwordLogin: true)
    await page.screenshot({ path: join(shots, 'login-sso-desktop.png') })
    await button.click()
    await page.waitForURL('**/library')
    assert.equal(new URL(page.url()).hash, '', 'hand-off code removed from the address bar')
    assert.equal(mock.state.requests.filter(r => r === 'POST /api/auth/oidc/exchange').length, 1, 'redeemed exactly once')
    const stored = await page.evaluate(() => ({ access: sessionStorage.getItem('semaje_access_token') ?? Object.values(sessionStorage).join(','), refresh: Object.values(localStorage).join(',') }))
    assert.match(stored.access, /synthetic-access/)
    assert.match(stored.refresh, /synthetic-refresh/)
    assert.deepEqual(problems, [])
    void context
  } finally { await close() }
})

test('SSO failure shows the reason and a way back; an expired hand-off is explained', async () => {
  mock.state.ssoRedirect = '/login/callback#error=' + encodeURIComponent('You signed in as eve@example.test, but no workspace on this server has invited you. Ask a workspace admin for an invite.')
  const { page, problems, close } = await open('/login')
  try {
    await page.getByRole('link', { name: /Sign in with/ }).click()
    await page.getByRole('alert').filter({ hasText: 'no workspace on this server has invited you' }).waitFor()
    await page.getByRole('heading', { name: "Sign-in didn't finish" }).waitFor()
    await page.goto('about:blank') // a hash-only change would not reload the page
    await page.goto(base + '/login/callback#handoff=used-already')
    await page.getByRole('alert').filter({ hasText: 'expired' }).waitFor()
    await page.getByRole('button', { name: 'Back to sign in' }).click()
    await page.waitForURL('**/login')
    assert.deepEqual(problems, [])
  } finally { mock.state.ssoRedirect = '/login/callback#handoff=h-1&return=%2Flibrary'; await close() }
})

test('SSO-only servers hide the password form; servers without SSO show no SSO button (phone width)', async () => {
  mock.state.sso = { enabled: true, displayName: 'Example SSO', passwordLogin: false }
  let { page, problems, close } = await open('/login', { width: 390, height: 844 })
  try {
    await page.getByRole('link', { name: 'Sign in with Example SSO' }).waitFor()
    assert.equal(await page.getByLabel('Password', { exact: true }).count(), 0)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1)
    await page.screenshot({ path: join(shots, 'login-sso-only-mobile.png') })
    assert.deepEqual(problems, [])
  } finally { await close() }
  mock.state.sso = { enabled: false, passwordLogin: true }
  ;({ page, problems, close } = await open('/login'))
  try {
    await page.getByLabel('Email', { exact: true }).waitFor()
    assert.equal(await page.getByRole('link', { name: /Sign in with/ }).count(), 0)
    assert.deepEqual(problems, [])
  } finally { mock.state.sso = { enabled: true, displayName: 'Example SSO', passwordLogin: true }; await close() }
})
