// The app wears the public site's look: every screen opens with one teal page head, headings are in
// DM Sans, and it holds at laptop and phone width, in light and dark. Needs Playwright (see ui.e2e.mjs).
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

const LONG = 'Quarterly planning with the field team, including a very long title that somebody pasted from a calendar invite'
before(async () => {
  mock.state.health = HEALTH.bothEngines
  mock.state.transcripts = [{ id: 't-1', title: LONG, text: 'It gets written down, word by word.', language: 'en', source: 'upload', task: 'transcribe', duration_sec: 840, created_at: '2026-12-20T09:00:00Z',
    segments: [{ start: 0, end: 4.2, text: 'It gets written down, word by word.', speaker: 'Speaker 1' }] }]
  process.env.SEMAJE_API_URL = `http://127.0.0.1:${await mock.start()}`
  const { createServer } = await import(pathToFileURL(resolve(root, 'node_modules/vite/dist/node/index.js')).href)
  vite = await createServer({ root, configFile: resolve(root, 'vite.config.js'), logLevel: 'error', server: { port: 0, host: '127.0.0.1' } })
  await vite.listen(); base = vite.resolvedUrls.local[0].replace(/\/$/, '')
  // PLAYWRIGHT_CHANNEL=chromium uses the full Chromium when the headless shell isn't installed.
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
})
after(async () => { await browser?.close(); await vite?.close(); await mock.stop() })

const SCREENS = {
  '/': 'Transcribe', '/library': 'Library', '/meetings': 'Meetings', '/t/t-1': LONG, '/share/t-1': LONG, '/onboarding': 'Set up the workspace before the first transcript.',
  '/join': 'Join Semaje', '/login/callback': "Sign-in didn't finish", '/settings/platform': 'Settings', '/settings/models': 'Speech models', '/settings/intelligence': 'Summaries and meeting notes',
  '/settings/api-keys': 'API keys', '/settings/integrations': 'Send transcripts to other tools', '/settings/observability': 'Activity and logs',
}
const FIELD = { light: 'rgb(11, 122, 112)', dark: 'rgb(10, 74, 68)' }

// WCAG contrast of an element's text against the band.
const contrast = (fg, bg) => {
  const lum = c => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05)
}

for (const [width, theme] of [[1280, 'light'], [390, 'light'], [1280, 'dark']]) {
  test(`every screen opens with the teal page head: ${width}px, ${theme}`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 860 } })
    await context.addInitScript(t => localStorage.setItem('theme', t), theme)
    try {
      await Promise.all(Object.entries(SCREENS).map(async ([path, title]) => {
        const page = await context.newPage(), problems = []
        page.on('pageerror', e => problems.push(e.message))
        await page.goto(base + path)
        await page.getByRole('heading', { level: 1, name: title }).waitFor()
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(300)
        const seen = await page.evaluate(() => {
          const head = document.querySelector('.page-head'), h1 = document.querySelector('h1'), box = head.getBoundingClientRect()
          return { h1s: document.querySelectorAll('h1').length, inside: head.contains(h1), field: getComputedStyle(head).backgroundColor, ink: getComputedStyle(h1).color,
            lede: head.querySelector('.lede') && getComputedStyle(head.querySelector('.lede')).color, font: getComputedStyle(h1).fontFamily, loaded: document.fonts.check('700 40px "DM Sans"'),
            gap: Math.round(box.top - document.querySelector('.site-header').getBoundingClientRect().bottom), full: Math.round(box.width) === document.documentElement.clientWidth,
            top: Math.round(scrollY), left: Math.round(h1.getBoundingClientRect().left - (document.querySelector('main').getBoundingClientRect().left + parseFloat(getComputedStyle(document.querySelector('main')).paddingLeft))), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }
        })
        await page.screenshot({ path: join(shots, `theme-${path.replace(/\W+/g, '-').slice(1) || 'home'}-${width}-${theme}.png`) })
        assert.equal(seen.h1s, 1, `${path}: one h1`); assert.ok(seen.inside, `${path}: h1 in the page head`)
        assert.equal(seen.field, FIELD[theme], path); assert.match(seen.font, /DM Sans/, path); assert.ok(seen.loaded, `${path}: DM Sans loaded`)
        assert.ok(contrast(seen.ink, seen.field) >= 4.5, `${path}: title contrast`); if (seen.lede) assert.ok(contrast(seen.lede, seen.field) >= 4.5, `${path}: lede contrast`)
        assert.ok(seen.gap === 0 && seen.full, `${path}: band is flush under the header (gap ${seen.gap})`)
        assert.equal(seen.top, 0, `${path}: opens at the top`)
        if (path !== '/join') assert.ok(Math.abs(seen.left) <= 6, `${path}: content lines up with the title (${seen.left}px off)`)
        assert.ok(seen.overflow <= 1, `${path}: page overflows by ${seen.overflow}px`)
        assert.deepEqual(problems, [], path); await page.close()
      }))
    } finally { await context.close() }
  })
}

test('an outage notice sits below the page head, above the content', async () => {
  mock.state.health = HEALTH.speechOffline
  const page = await browser.newPage()
  try {
    await page.goto(base + '/settings/models')
    const y = async s => (await page.locator(s).first().boundingBox()).y
    await page.locator('.server-notice').waitFor()
    assert.ok(await y('.page-head') < await y('.server-notice') && await y('.server-notice') < await y('.settings-sections'))
  } finally { await page.close(); mock.state.health = HEALTH.bothEngines }
})
