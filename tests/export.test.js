import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as client from '../src/utils/apiClient.js'

test('exports use the authenticated client and preserve the download name', async t => {
  globalThis.sessionStorage = { getItem: () => 'test-session' }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/transcripts/abc/export/txt')
    assert.equal(init.headers.Authorization, 'Bearer test-session')
    return new Response('weekly update', { headers: { 'content-disposition': 'attachment; filename="notes.txt"' } })
  })
  const { blob, filename } = await client.exportTranscript('abc', 'txt')
  assert.equal(await blob.text(), 'weekly update')
  assert.equal(filename, 'notes.txt')
})

test('permission errors do not download an error document', async t => {
  globalThis.sessionStorage = { getItem: () => '' }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Export denied' }, { status: 403 }))
  await assert.rejects(client.exportTranscript('abc', 'srt'), /Export denied/)
})
