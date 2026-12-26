import { Fragment, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AppContext } from '../../context/AppContext'
import { accuracyEvidence, downloadPercent, modelGroups, modelStatus } from '../../utils/modelState'
import {
  Check, Cpu, Download, Gauge, HardDrive, LoaderCircle, MemoryStick,
  RefreshCw, ServerCog, Trash2, Zap,
} from 'lucide-react'
import PageHead from '../ui/PageHead'
import {
  activateSttModel, deleteSttModel, downloadSttModel, getSttRuntime,
} from '../../utils/apiClient'

const BACKENDS = [
  { id: 'faster-whisper', label: 'Whisper', hint: '99 languages listed by its authors · word timing · translation' },
  { id: 'whisper.cpp', label: 'whisper.cpp', hint: 'Whisper on Metal/CPU via native binary' },
  { id: 'omnilingual', label: 'Omnilingual ASR', hint: 'About 1,600 languages listed by its authors · accuracy measured here for a few' },
  { id: 'diarization', label: 'Speaker labels', hint: 'Tells people apart by voice, so transcripts show who said what. Optional: download one to turn it on. Tested here on English voices only.' },
]

const rankLabel = id => {
  if (id === 'large-v3') return 'LV3'
  if (id === 'large-v3-turbo') return 'LVT'
  if (/^(tiny|base|small|medium|large-v2)/.test(id)) return id.startsWith('large') ? 'LV2' : id.slice(0, 2).toUpperCase()
  const omni = id.match(/omniASR_(CTC|LLM)_(\d+[MB])/)
  if (omni) return `${omni[1][0]}${omni[2]}`
  const known = { 'wespeaker-campplus': 'C++', 'wespeaker-resnet34': 'R34', 'wespeaker-resnet293': '293', 'nemo-titanet-large': 'TN', '3dspeaker-campplus-zh-en': '3D',
    'wespeaker-resnet152': '152', 'wespeaker-resnet221': '221', '3dspeaker-eres2net-en': 'E2', '3dspeaker-eres2netv2-zh': 'E2v2',
    'large-v3-turbo-q5_0': 'LVT', 'large-v3-q5_0': 'LV3', 'distil-large-v3.5': 'DL', 'distil-medium.en': 'DM', 'distil-small.en': 'DS',
    'kb-whisper-small': 'SV', 'kb-whisper-large': 'SV', 'ivrit-large-v3-turbo': 'HE', 'kotoba-whisper-v2': 'JA', 'kinyarwanda-large-v3-turbo': 'RW' }
  return known[id] || id.slice(0, 2).toUpperCase()
}


export default function ModelManagerPage() {
  const [runtime, setRuntime] = useState(null)
  const [params, setParams] = useSearchParams()
  const backend = BACKENDS.some(b => b.id === params.get('engine')) ? params.get('engine') : 'faster-whisper'
  const setBackend = id => setParams(id === 'faster-whisper' ? {} : { engine: id }, { replace: true })
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState('')
  const { server } = useContext(AppContext)
  const engines = server?.health?.stt?.engines || {}

  const load = useCallback(async () => {
    setError('')
    try { setRuntime(await getSttRuntime()) }
    catch (err) { setError(err.message) }
  }, [])

  useEffect(() => { load() }, [load])

  const models = useMemo(
    () => runtime?.models?.filter(model => model.backend === backend) || [],
    [runtime, backend],
  )

  const downloading = !!runtime?.models?.some(m => m.download?.state === 'downloading')
  useEffect(() => {
    if (!downloading) return undefined
    const timer = setInterval(async () => {
      try {
        const next = await getSttRuntime()
        setRuntime(next)
        if (!next.models.some(m => m.download?.state === 'downloading')) server?.recheck?.()
      } catch { /* keep the last state; the next tick tries again */ }
    }, 1500)
    return () => clearInterval(timer)
  }, [downloading, server?.recheck])

  const act = async (key, operation) => {
    setBusy(key)
    setError('')
    try { await operation(); await load(); server?.recheck?.() }
    catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  return (
    <>
    <PageHead title="Speech models" lede="Two open-source engine families run side by side: Whisper for the languages it handles best, and Omnilingual ASR, whose authors list about 1,600 languages. Models and audio stay on this server.">
      <button type="button" className="icon-button p-2.5" onClick={load} title="Refresh" aria-label="Refresh speech models">
        <RefreshCw size={16} aria-hidden="true" />
      </button>
    </PageHead>
    <main className="page">
      <section className="app-panel p-5 sm:p-6 overflow-hidden runtime-hero">
        <p className="text-sm muted max-w-2xl">
          Accuracy varies widely by language and model size and has been measured here for only a few. Each request
          goes to the engine chosen for its language.
        </p>

        {runtime && (
          <div className="runtime-readout mt-6">
            <div><Cpu size={16} /><span>{runtime.hardware.cpuCount} CPU cores</span></div>
            <div><MemoryStick size={16} /><span>{Math.round(runtime.hardware.ramMb / 1024)} GB RAM</span></div>
            <div><Zap size={16} /><span>{runtime.hardware.device} / {runtime.hardware.computeType}</span></div>
            <div><Gauge size={16} /><span>{runtime.queue.workerSlots} worker slot{runtime.queue.workerSlots === 1 ? '' : 's'}</span></div>
          </div>
        )}
      </section>

      <div className="mt-5 flex items-center justify-between gap-3 flex-wrap">
        <div className="segmented-control" role="group" aria-label="Speech engine">
          {BACKENDS.map(item => (
            <button type="button" key={item.id} title={item.hint} aria-pressed={backend === item.id} data-active={backend === item.id} onClick={() => setBackend(item.id)}>{item.label}</button>
          ))}
        </div>
        {runtime && (
          <div className="text-xs muted">
            whisper: {runtime.activeByFamily?.whisper?.backend || runtime.active.backend} / {runtime.activeByFamily?.whisper?.model || runtime.active.model}
            {runtime.activeByFamily?.omnilingual && <> · omnilingual: {runtime.activeByFamily.omnilingual.model}</>}
            {runtime.models.some(m => m.family === 'diarization') && <> · speaker labels: {runtime.models.find(m => m.family === 'diarization' && m.active)?.id || 'off'}</>}
          </div>
        )}
      </div>

      <p className="mt-3 text-sm muted">{BACKENDS.find(b => b.id === backend)?.hint}</p>
      {error && <div className="error-banner mt-4" role="alert">{error}</div>}

      {!runtime ? (
        <div className="app-panel mt-4 p-10 flex justify-center"><LoaderCircle className="animate-spin" /></div>
      ) : (
        <section className="model-ledger mt-4">
          {!models.length && <p className="p-6 text-sm muted">This server's speech service has no models of this kind. Updating it may add them.</p>}
          {modelGroups(models).map(group => (
          <Fragment key={group.id}>
          {group.title && (
            <div className="model-group">
              <h2>{group.title}</h2>
              {group.id && <p>Used only for {group.models[0].languageName}. Other languages keep their model.{group.id === 'kin' && ' Choose Kinyarwanda when you transcribe; it cannot be detected.'}</p>}
            </div>
          )}
          {group.models.map(model => {
            const key = `${model.backend}:${model.id}`
            const running = model.download?.state === 'downloading'
            const percent = downloadPercent(model.download)
            const pending = busy === key || running
            const recommended = model.family === 'diarization'
              ? runtime.hardware.recommendedDiarizationModel === model.id
              : model.family === 'omnilingual'
              ? runtime.hardware.recommendedOmnilingualModel === model.id
              : runtime.hardware.recommendedModel === model.id
            const status = modelStatus(model, engines)
            const evidence = accuracyEvidence(model)
            return (
              <article className="model-row" key={key} data-active={model.active} data-state={status.key}>
                <div className="model-rank">{rankLabel(model.id)}</div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    {group.title ? <h3 className="font-semibold">{model.label}</h3> : <h2 className="font-semibold">{model.label}</h2>}
                    <span className={`status-chip ${status.tone === 'success' ? 'success' : ''} ${status.tone === 'warning' ? 'warning' : ''}`}>
                      {status.tone === 'success' && <Check size={11} aria-hidden="true" />} {status.label}
                    </span>
                    {recommended && <span className="status-chip">recommended</span>}
                    {model.license && <span className="status-chip" title={model.license.url}>{model.license.spdx}</span>}
                    {model.languages > 1 && <span className="status-chip">{model.languages.toLocaleString()} languages listed</span>}
                  </div>
                  <div className="model-specs mt-2">
                    <span><HardDrive size={13} /> {model.diskMb >= 1000 ? `${model.diskMb / 1000} GB` : `${model.diskMb} MB`}</span>
                    <span><MemoryStick size={13} /> {(model.ramMb / 1000).toFixed(model.ramMb % 1000 ? 1 : 0)} GB RAM</span>
                    <span><Gauge size={13} /> {model.speed}</span>
                    {model.summary && <span>{model.summary}</span>}
                    {status.detail && <span><ServerCog size={13} aria-hidden="true" /> {status.detail}</span>}
                  </div>
                  {model.download?.state === 'failed' && !running && <p className="mt-2 text-sm" style={{ color: 'var(--danger)' }} role="alert">Download failed: {model.download.error}</p>}
                </div>
                <div className="model-accuracy" title={evidence.detail}>
                  <span className="text-xs muted">{evidence.measured ? (model.family === 'diarization' ? 'Tested here' : 'Measured here') : 'Accuracy'}</span>
                  <strong>{evidence.summary}</strong>
                  <span className="text-xs muted">{evidence.detail}</span>
                </div>
                <div className="model-actions">
                  {pending ? <span className="flex items-center gap-2 text-xs muted" role="status"><LoaderCircle className="animate-spin" size={17} aria-hidden="true" /> {model.installed && !running ? 'Working…' : percent === null ? 'Downloading…' : `Downloading ${percent}%`}</span> : (
                    <>
                      {!model.installed && model.available !== false && (
                        <button type="button" className="secondary-button compact" aria-label={`Download ${model.label}`} disabled={!!busy} onClick={() => act(key, () => downloadSttModel(model.backend, model.id))}>
                          <Download size={14} aria-hidden="true" /> Download
                        </button>
                      )}
                      {model.installed && !model.active && (
                        <button type="button" className="secondary-button compact" onClick={() => act(key, () => activateSttModel(model.backend, model.id))}>
                          <Zap size={14} aria-hidden="true" /> Use
                        </button>
                      )}
                      {model.installed && model.active && model.language && (
                        <button type="button" className="secondary-button compact" aria-label={`Stop using ${model.label}`} onClick={() => act(key, () => activateSttModel(model.backend, model.id, false))}>Stop using</button>
                      )}
                      {model.installed && (!model.active || model.language || model.family === 'diarization') && confirmDelete !== key && (
                        <button type="button" className="icon-button danger p-2" title={`Delete ${model.label}`} aria-label={`Delete ${model.label}`} onClick={() => setConfirmDelete(key)}>
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      )}
                      {confirmDelete === key && (
                        <span className="flex gap-2 items-center flex-wrap">
                          <span className="text-xs">Delete its files? Using it again means downloading it again.</span>
                          <button type="button" className="danger-button compact" onClick={() => { setConfirmDelete(''); act(key, () => deleteSttModel(model.backend, model.id)) }}>Delete</button>
                          <button type="button" className="secondary-button compact" onClick={() => setConfirmDelete('')}>Cancel</button>
                        </span>
                      )}
                    </>
                  )}
                </div>
              </article>
            )
          })}
          </Fragment>
          ))}
        </section>
      )}
    </main>
    </>
  )
}
