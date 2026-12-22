import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('offline status controls the warning and both recording starts, but never Stop', async t => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { default: LiveTranscription } = await vite.ssrLoadModule('/src/components/LiveTranscription.jsx')
  const OFFLINE = 'The microphone needs the Semaje server, and it is offline right now.'
  const render = (isBlocked, segments = [], isRecording = false) => renderToStaticMarkup(
    createElement(LiveTranscription, { blockedReason: isBlocked ? OFFLINE : '', liveTranscribe: { segments, isRecording } })
  )
  function disabled(html, label) {
    const button = html.match(/<button\b.*?<\/button>/gs)?.find(tag => tag.includes(label))
    assert.ok(button, `Missing ${label} button`)
    return button.includes(' disabled=')
  }

  const previous = [{ id: 1, status: 'done', text: 'Hello' }]
  for (const isBlocked of [true, false]) {
    const idle = render(isBlocked)
    assert.equal(idle.includes(OFFLINE), isBlocked, 'warning should follow service status')
    assert.equal(disabled(idle, 'Start recording'), isBlocked)
    assert.equal(disabled(render(isBlocked, previous), 'Record again'), isBlocked)
  }
  assert.equal(disabled(render(true, [], true), 'Stop'), false)
})
