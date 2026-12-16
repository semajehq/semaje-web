import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as client from '../src/utils/apiClient.js'

function health(t, body) {
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(path, '/api/health')
    assert.equal(options.cache, 'no-store')
    return Response.json(body)
  })
}

test('a team API requires sign-in even for the default static build', async t => {
  health(t, { ok: true, mode: 'local-db', stt: { reachable: false } })
  assert.deepEqual(await client.platformStatus(), { authRequired: true, speech: 'offline' })
})

test('single user can browse the library while speech models load', async t => {
  health(t, { ok: true, mode: 'single-user', stt: { reachable: true, engines: { whisper: { ready: false }, omnilingual: null } } })
  assert.deepEqual(await client.platformStatus(), { authRequired: false, speech: 'loading' })
})

test('any loaded engine can serve requests', async t => {
  health(t, { ok: true, mode: 'local-db', stt: { reachable: true, engines: { whisper: { ready: true }, omnilingual: null } } })
  assert.equal((await client.platformStatus()).speech, 'ready')
})

test('an invalid health response cannot opt the client out of login', async t => {
  health(t, { ok: true })
  await assert.rejects(client.platformStatus(), /configuration/)
})

test('a temporary refresh outage keeps the session available for retry', async t => {
  const values = new Map()
  globalThis.localStorage = globalThis.sessionStorage = {
    getItem: key => values.get(key), setItem: (key, val) => values.set(key, val), removeItem: key => values.delete(key),
  }
  client.setTokens({ refreshToken: 'retry' })
  t.mock.method(globalThis, 'fetch', async path => new Response(null, {
    status: path === '/api/auth/refresh' ? 503 : 401,
  }))
  await assert.rejects(client.me())
  assert.equal(client.getRefreshToken(), 'retry')
})
