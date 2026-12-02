import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPoller } from '../src/utils/poller.js'

function fakeTimers() {
  let nextId = 1
  const pending = new Map()
  return {
    setTimeout(fn, ms) { const id = nextId++; pending.set(id, { fn, ms }); return id },
    clearTimeout(id) { pending.delete(id) },
    get count() { return pending.size },
    async fire() {
      const [[id, { fn }]] = pending
      pending.delete(id)
      await fn()
    },
  }
}

const deferred = () => {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}

test('schedules the next tick only after the current one finishes', async () => {
  const timers = fakeTimers()
  const gate = deferred()
  let calls = 0
  const poller = createPoller({ interval: 5000, timers, shouldContinue: () => true, tick: async () => { calls++; await gate.promise } })
  const first = poller.now()
  assert.equal(poller.inFlight, true)
  assert.equal(timers.count, 0, 'no timer while a request is in flight')
  poller.poke()
  assert.equal(timers.count, 0, 'poke during flight does not schedule')
  gate.resolve()
  await first
  assert.equal(calls, 1)
  assert.equal(timers.count, 1)
})

test('stops scheduling when shouldContinue turns false (all runs terminal or page hidden)', async () => {
  const timers = fakeTimers()
  let keepGoing = true
  let calls = 0
  const poller = createPoller({ interval: 5000, timers, shouldContinue: () => keepGoing, tick: async () => { calls++ } })
  await poller.now()
  assert.equal(timers.count, 1)
  keepGoing = false
  await timers.fire()
  assert.equal(calls, 2)
  assert.equal(timers.count, 0)
  poller.poke()
  assert.equal(timers.count, 0)
  keepGoing = true
  poller.poke()
  assert.equal(timers.count, 1, 'resumes when a run becomes active again')
})

test('now() during a flight coalesces into one follow-up tick, never parallel', async () => {
  const timers = fakeTimers()
  const gates = [deferred(), deferred()]
  let active = 0
  let maxActive = 0
  let calls = 0
  const poller = createPoller({
    interval: 5000, timers, shouldContinue: () => true,
    tick: async () => { const g = gates[calls++]; active++; maxActive = Math.max(maxActive, active); await g.promise; active-- },
  })
  const first = poller.now()
  poller.now(); poller.now(); poller.now()
  gates[0].resolve()
  await Promise.resolve(); await Promise.resolve()
  gates[1].resolve()
  await first
  assert.equal(calls, 2)
  assert.equal(maxActive, 1)
  assert.equal(timers.count, 1)
})

test('errors are reported and polling continues', async () => {
  const timers = fakeTimers()
  const errors = []
  const poller = createPoller({ interval: 5000, timers, shouldContinue: () => true, onError: e => errors.push(e.message), tick: async () => { throw new Error('boom') } })
  await poller.now()
  assert.deepEqual(errors, ['boom'])
  assert.equal(timers.count, 1)
})

test('pause drops the timer, stop ends it for good', async () => {
  const timers = fakeTimers()
  let calls = 0
  const poller = createPoller({ interval: 5000, timers, shouldContinue: () => true, tick: async () => { calls++ } })
  await poller.now()
  poller.pause()
  assert.equal(timers.count, 0)
  poller.poke()
  assert.equal(timers.count, 1)
  poller.stop()
  assert.equal(timers.count, 0)
  await poller.now()
  poller.poke()
  assert.equal(calls, 1)
  assert.equal(timers.count, 0)
})
