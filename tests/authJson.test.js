// Sign-in endpoints: a 401/403 carries the reason (wrong password, expired SSO hand-off, SSO-only
// server). It must be shown as-is, not replaced by the generic "Your session ended" text used for
// lapsed sessions elsewhere. Regression for the SSO callback showing the wrong message.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authJson } from '../src/utils/apiClient.js'

const res = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status })

test('401 with a sentence keeps the server wording', async () => {
  await assert.rejects(authJson(res(401, { error: 'Invalid email or password' })), { message: 'Invalid email or password', status: 401 })
  await assert.rejects(authJson(res(401, { error: 'This sign-in has expired. Start again.' })), { message: /expired/ })
})

test('403 sso_only text is kept; bare codes fall back to plain wording', async () => {
  await assert.rejects(authJson(res(403, { error: 'This server uses single sign-on. Use the sign-in button.' })), { message: /single sign-on/ })
  await assert.rejects(authJson(res(401, { error: 'unauthorized' })), { message: 'Your session ended. Sign in again.' })
  await assert.rejects(authJson(res(401)), { message: 'Your session ended. Sign in again.' })
})

test('success returns the body; 400 validation and 500 use the shared classifier', async () => {
  assert.deepEqual(await authJson(res(200, { accessToken: 'a' })), { accessToken: 'a' })
  await assert.rejects(authJson(res(400, { error: 'Validation failed', details: ['email: Invalid email'] })), e => e.status === 400)
  await assert.rejects(authJson(res(500, { error: 'Something went wrong', requestId: 'r1' })), e => e.status === 500 && e.message.length > 0)
})
