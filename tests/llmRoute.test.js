import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resultForRoute, routeKey, routeProblems, switchAdapter, formatBytes } from '../src/utils/llmRoute.js'

const ollama = { adapter: 'ollama', endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5:3b', preset: {} }

test('a test result is shown only for the route it tested (the stale Ollama error bug)', () => {
  const failed = { ok: false, error: 'Ollama HTTP 404', tested: { adapter: 'ollama', endpoint: 'http://127.0.0.1:11434/', model: 'qwen2.5:3b' } }
  assert.equal(resultForRoute(failed, ollama), failed, 'trailing slash is the same route')
  assert.equal(resultForRoute(failed, switchAdapter(ollama, 'llama-cpp')), null, 'switching adapter hides it')
  assert.equal(resultForRoute(failed, { ...ollama, model: 'llama3.2:1b' }), null, 'changing model hides it')
  assert.equal(resultForRoute(failed, { ...ollama, endpoint: 'http://10.0.0.5:11434' }), null, 'changing address hides it')
  assert.equal(resultForRoute({ ok: true }, ollama), null, 'results without a tested route are never shown')
  const claude = { ok: true, tested: { adapter: 'claude-local', endpoint: null, model: 'claude-local' } }
  assert.equal(resultForRoute(claude, { adapter: 'claude-local', model: 'anything' }), claude, 'claude-local ignores model/endpoint')
})

test('switching adapters clears the old model and endpoint', () => {
  const next = switchAdapter(ollama, 'llama-cpp')
  assert.deepEqual([next.adapter, next.endpoint, next.model], ['llama-cpp', 'http://127.0.0.1:8081', ''])
  assert.equal(switchAdapter(ollama, 'claude-local').endpoint, undefined)
  assert.notEqual(routeKey(ollama), routeKey(next))
})

test('route problems are spelled out before testing or saving', () => {
  assert.deepEqual(routeProblems({ adapter: 'ollama', endpoint: '', model: '' }), ['Enter the server address.', 'Choose or type a model.'])
  assert.match(routeProblems({ adapter: 'ollama', endpoint: 'localhost:11434', model: 'x' })[0], /full URL/)
  assert.deepEqual(routeProblems({ adapter: 'claude-local' }), [])
  assert.deepEqual(routeProblems(ollama), [])
})

test('formatBytes', () => {
  assert.equal(formatBytes(1_900_000_000), '1.9 GB')
  assert.equal(formatBytes(650_000_000), '650 MB')
  assert.equal(formatBytes(undefined), '')
})
