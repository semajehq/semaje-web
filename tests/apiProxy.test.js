import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiTarget, proxyErrorHandler, unreachableBody } from '../dev/apiProxy.js'

test('API target: SEMAJE_API_URL, then API_PORT, then PORT, then 3001', () => {
  assert.equal(apiTarget({ SEMAJE_API_URL: 'http://127.0.0.1:18080/' }), 'http://127.0.0.1:18080')
  assert.equal(apiTarget({ API_PORT: '18080', PORT: '9' }), 'http://localhost:18080')
  assert.equal(apiTarget({ PORT: '4000' }), 'http://localhost:4000')
  assert.equal(apiTarget({}), 'http://localhost:3001')
})

function fakeRes() {
  return {
    headersSent: false, status: null, headers: null, body: '',
    writeHead(status, headers) { this.status = status; this.headers = headers },
    end(body = '') { this.body += body },
  }
}

test('a refused connection answers JSON api_unreachable naming the target', () => {
  const logs = []
  const handler = proxyErrorHandler('http://localhost:3001', { log: m => logs.push(m), now: () => 0 })
  const res = fakeRes()
  handler(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }), {}, res)
  assert.equal(res.status, 502)
  assert.equal(res.headers['Content-Type'], 'application/json')
  const body = JSON.parse(res.body)
  assert.deepEqual(body, unreachableBody('http://localhost:3001'))
  assert.match(body.hint, /localhost:3001/)
  assert.match(logs[0], /ECONNREFUSED/)
})

test('logs at most once per 10 s so the terminal stays readable', () => {
  const logs = []
  let t = 100_000
  const handler = proxyErrorHandler('x', { log: m => logs.push(m), now: () => t })
  handler(new Error('a'), {}, fakeRes()); t += 1000
  handler(new Error('b'), {}, fakeRes()); t += 10_001
  handler(new Error('c'), {}, fakeRes())
  assert.equal(logs.length, 2)
})

test('websocket upgrades get their socket closed, not a crash', () => {
  let destroyed = false
  proxyErrorHandler('x', { log: () => {} })(new Error('a'), {}, { destroy() { destroyed = true } })
  assert.equal(destroyed, true)
})
