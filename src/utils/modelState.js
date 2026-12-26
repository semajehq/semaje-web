// Speech model state for Settings → Speech models, reconciled from three sources:
// the model list (/api/admin/stt: active, installed, cachedBytes), and engine readiness (/api/health
// stt.engines.<family>.ready). The speech service reports cachedBytes = 0 for some installed weights
// (Omnilingual), so size is "not reported", never "not cached", when the model is installed.

/** Results measured in this project (docs/languages.md). Anything absent here has not been measured. */
export const MEASURED = {
  'faster-whisper:base': {
    summary: 'English CER 2.8% (FLEURS spot check, 5 clips)',
    detail: 'Measured on a laptop CPU, read speech. Whisper base on Swahili: CER 24.3%.',
  },
  'omnilingual:omniASR_CTC_300M_v2': {
    summary: 'Swahili CER 4.9%, Dholuo 6.9–10.7%, Amharic 11.6%, Kikuyu 21.4%, Yoruba 26.1%',
    detail: 'FLEURS spot checks (5 clips per language) and WAXAL Kikuyu/Dholuo (40 clips), read speech. Other languages are not measured.',
  },
  // semaje-stt README, "Who said what": 6 stitched conversations of 2 to 4 synthetic voices, plus one real recording.
  'diarization:wespeaker-campplus': {
    summary: 'Counted the speakers right in 6 of 6 test conversations',
    detail: '6–13% of speech missed or given to the wrong person. Synthetic English voices, nobody talking over anyone; real meetings are harder.',
  },
  'diarization:wespeaker-resnet34': {
    summary: 'Counted the speakers right in 6 of 6 test conversations',
    detail: '4–13% of speech missed or given to the wrong person. Found 3 people in a real recording of 2.',
  },
}

const size = bytes => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`)

export function modelStatus(model, engines = {}) {
  const engine = engines?.[model.family]
  const engineReady = Boolean(engine?.ready) && (!engine.model || engine.model === model.id)
  const onDisk = model.installed ? (model.cachedBytes ? `${size(model.cachedBytes)} on disk` : 'on disk (size not reported)') : ''
  if (model.available === false) {
    return { key: 'unavailable', label: 'Engine not installed', tone: 'muted', detail: 'This server does not have the engine software for this model.' }
  }
  if (model.download?.state === 'downloading') {
    return { key: 'downloading', label: 'Downloading', tone: 'neutral', detail: 'It carries on if you leave this page.' }
  }
  // A single-language model works next to the general one, for its language only.
  if (model.language && model.active && model.installed) {
    return { key: 'ready', label: `In use for ${model.languageName}`, tone: 'success', detail: onDisk }
  }
  // Speaker models load for each recording, so there is no engine readiness to report.
  if (model.family === 'diarization' && model.active && model.installed) {
    return { key: 'ready', label: 'In use', tone: 'success', detail: onDisk }
  }
  // Readiness from the running engine is the stronger signal: it can transcribe right now.
  if (model.active && engineReady) {
    return { key: 'ready', label: 'In use, ready', tone: 'success', detail: onDisk || 'Loaded by the speech service (files not found in its model cache list).' }
  }
  if (model.active && model.installed) {
    return { key: 'selected-not-loaded', label: 'Selected, not ready', tone: 'warning', detail: `${onDisk}. The speech service has not reported this engine as ready yet.` }
  }
  if (model.active) {
    return { key: 'selected-missing', label: 'Selected, not downloaded', tone: 'warning', detail: 'Configured as the model to use, but its files are not on this server, so this engine cannot transcribe.' }
  }
  if (model.installed) return { key: 'downloaded', label: 'Downloaded', tone: 'neutral', detail: onDisk }
  return { key: 'not-downloaded', label: 'Not downloaded', tone: 'neutral', detail: model.diskMb ? `About ${model.diskMb >= 1000 ? `${model.diskMb / 1000} GB` : `${model.diskMb} MB`} to download.` : '' }
}

/** Whole percent of a running download, or null when unknown. The total is approximate, so never 100 while running. */
export function downloadPercent(download) {
  if (!download?.totalBytes || download.doneBytes == null) return null
  return Math.min(99, Math.floor((download.doneBytes / download.totalBytes) * 100))
}

/** Models under headings: general ones first, then one group per language. A single group has no heading. */
export function modelGroups(models) {
  const groups = new Map([['', { title: 'Any language', models: [] }]])
  for (const m of models) {
    const id = m.language || ''
    if (!groups.has(id)) groups.set(id, { title: `${m.languageName} only`, models: [] })
    groups.get(id).models.push(m)
  }
  const list = [...groups.entries()].map(([id, g]) => ({ id, ...g })).filter(g => g.models.length)
  return list.length > 1 ? list : list.map(g => ({ ...g, title: '' }))
}

/** Speaker labels on this server: 'on', 'off' (no speaker model), or 'unknown' (offline, or an older server). */
export function speakerLabelState(health) {
  if (!health?.stt?.reachable || health.stt.diarization === undefined) return 'unknown'
  return health.stt.diarization ? 'on' : 'off'
}

export function accuracyEvidence(model) {
  const measured = MEASURED[`${model.backend}:${model.id}`]
  if (measured) return { measured: true, ...measured }
  return {
    measured: false,
    summary: 'Not measured here',
    detail: model.accuracy ? `The model's authors rank it "${model.accuracy}" among its family; larger models are usually more accurate. Semaje has not measured it.` : 'Semaje has not measured it.',
  }
}
