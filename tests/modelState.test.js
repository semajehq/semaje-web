import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accuracyEvidence, downloadPercent, modelGroups, modelStatus, speakerLabelState } from '../src/utils/modelState.js'

// Shapes captured read-only from a running instance (/api/admin/stt and /api/health), 2026-12-22.
const ctc = { backend: 'omnilingual', id: 'omniASR_CTC_300M_v2', family: 'omnilingual', active: true, installed: true, cachedBytes: 0, available: true, accuracy: 'good', diskMb: 1300 }
const base = { backend: 'faster-whisper', id: 'base', family: 'whisper', active: true, installed: true, cachedBytes: 147888061, available: true, accuracy: 'good' }
const engines = { whisper: { model: 'base', ready: true }, omnilingual: { model: 'omniASR_CTC_300M_v2', ready: true } }

test('the observed mismatch: active + installed + cachedBytes 0 + engine ready is "In use, ready", not "not cached"', () => {
  const s = modelStatus(ctc, engines)
  assert.equal(s.key, 'ready')
  assert.match(s.detail, /size not reported/)
  assert.doesNotMatch(JSON.stringify(s), /not cached/)
  assert.equal(modelStatus(base, engines).detail, '141 MB on disk')
})

test('active but the engine is not ready, or the files are missing, is never shown as ready', () => {
  assert.equal(modelStatus(ctc, { omnilingual: { model: 'omniASR_CTC_300M_v2', ready: false } }).key, 'selected-not-loaded')
  assert.equal(modelStatus(ctc, {}).key, 'selected-not-loaded', 'speech service offline')
  assert.equal(modelStatus(ctc, { omnilingual: { model: 'omniASR_LLM_1B_v2', ready: true } }).key, 'selected-not-loaded', 'a different model is loaded')
  assert.equal(modelStatus({ ...ctc, installed: false }, {}).key, 'selected-missing')
  assert.equal(modelStatus({ ...ctc, installed: false }, engines).key, 'ready', 'a running engine outranks the cache scan')
  assert.equal(modelStatus({ ...ctc, active: false, installed: false }, engines).key, 'not-downloaded')
  assert.equal(modelStatus({ ...ctc, available: false }, engines).key, 'unavailable')
})

test('accuracy: measured models cite results; everything else says it was not measured', () => {
  assert.equal(accuracyEvidence(ctc).measured, true)
  assert.match(accuracyEvidence(ctc).summary, /Swahili CER 4\.9%/)
  const large = accuracyEvidence({ backend: 'faster-whisper', id: 'large-v3', accuracy: 'highest' })
  assert.equal(large.measured, false)
  assert.equal(large.summary, 'Not measured here')
  assert.match(large.detail, /authors rank it "highest"/)
  assert.equal(accuracyEvidence({ backend: 'whisper.cpp', id: 'base', accuracy: 'good' }).measured, false, 'same weights, different runtime: not claimed')
})

test('speaker models: in use once downloaded, with no engine to wait for', () => {
  const m = { backend: 'diarization', family: 'diarization', id: 'wespeaker-campplus', installed: true, active: true, cachedBytes: 29281678, available: true }
  assert.equal(modelStatus(m, engines).label, 'In use')
  assert.equal(modelStatus({ ...m, active: false }, engines).label, 'Downloaded')
  assert.equal(modelStatus({ ...m, available: false }, engines).key, 'unavailable')
  assert.equal(accuracyEvidence(m).measured, true)
  assert.equal(accuracyEvidence({ ...m, id: 'nemo-titanet-large' }).measured, false)
})

test('speaker labels: only a server that answers can be said to lack them', () => {
  assert.equal(speakerLabelState({ stt: { reachable: true, diarization: { model: 'x' } } }), 'on')
  assert.equal(speakerLabelState({ stt: { reachable: true, diarization: null } }), 'off')
  for (const h of [null, { stt: { reachable: false, diarization: null } }, { stt: { reachable: true } }]) assert.equal(speakerLabelState(h), 'unknown')
})

test('single-language models: named by language, grouped after the general ones, and downloads show progress', () => {
  const en = { backend: 'faster-whisper', family: 'whisper', id: 'base.en', language: 'eng', languageName: 'English', installed: true, active: true, available: true }
  assert.equal(modelStatus(en, engines).label, 'In use for English')
  assert.equal(modelStatus({ ...en, installed: false, active: false, download: { state: 'downloading' } }, engines).key, 'downloading')
  assert.deepEqual(modelGroups([en, base]).map(g => g.title), ['Any language', 'English only'])
  assert.deepEqual(modelGroups([ctc]).map(g => g.title), [''], 'one group needs no heading')
  assert.equal(downloadPercent({ doneBytes: 50, totalBytes: 200 }), 25)
  assert.equal(downloadPercent({ doneBytes: 201, totalBytes: 200 }), 99)
  for (const d of [null, { doneBytes: null, totalBytes: null }]) assert.equal(downloadPercent(d), null)
})
