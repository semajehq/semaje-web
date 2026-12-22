import { useEffect, useMemo, useState } from 'react'
import { Check, CircleAlert, Cloud, LoaderCircle, Play, Save, Search, Server, Terminal } from 'lucide-react'
import { discoverLlmModels, getLlmProviders, getLlmSettings, saveLlmSettings, testLlmSettings } from '../../utils/apiClient'
import { formatBytes, resultForRoute, routeKey, routeProblems, switchAdapter } from '../../utils/llmRoute'
import { ErrorState, Loading } from '../ui/States'

const PRESET_LABELS = {
  summary: 'Summary', decisions: 'Decisions', actionItems: 'Action items',
  risks: 'Risks', followUps: 'Follow-ups', chapters: 'Chapters',
}
const DEFAULT_PRESET = { summary: true, decisions: true, actionItems: true, risks: true, followUps: true, chapters: true }
const MANUAL = '__manual__'

export default function IntelligenceSettingsPage() {
  const [config, setConfig] = useState(null)
  const [savedKey, setSavedKey] = useState('')
  const [loadError, setLoadError] = useState(null)
  const [providers, setProviders] = useState(null)
  const [providersError, setProvidersError] = useState('')
  const [discovery, setDiscovery] = useState(null) // { forKey, status, models, message }
  const [discovering, setDiscovering] = useState(false)
  const [testResult, setTestResult] = useState(null)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveState, setSaveState] = useState('') // '' | 'saved'
  const [saveError, setSaveError] = useState('')
  const [problems, setProblems] = useState([])

  const load = async () => {
    setLoadError(null)
    try {
      const value = await getLlmSettings()
      const next = { ...value, preset: { ...DEFAULT_PRESET, ...(value?.preset || {}) } }
      setConfig(next); setSavedKey(routeKey(next) + JSON.stringify(next.preset))
      if (next.adapter !== 'claude-local' && next.endpoint) findModels(next)
    } catch (error) { setLoadError(error) }
    getLlmProviders().then(setProviders).catch(error => setProvidersError(error.message))
  }
  useEffect(() => { load() }, [])

  const local = useMemo(() => (providers || []).filter(p => p.kind === 'local'), [providers])
  const hosted = useMemo(() => (providers || []).filter(p => p.kind === 'hosted'), [providers])
  const selected = local.find(p => p.adapter === config?.adapter)
  const needsEndpoint = config && config.adapter !== 'claude-local'
  const key = config ? routeKey(config) : ''
  const shownResult = resultForRoute(testResult, config)
  const shownDiscovery = discovery && discovery.forKey === `${config?.adapter}|${(config?.endpoint || '').replace(/\/$/, '')}` ? discovery : null
  const dirty = config && savedKey !== routeKey(config) + JSON.stringify(config.preset)

  // Any edit to the route invalidates its diagnostics: problems, save errors and (via resultForRoute) test results.
  const editRoute = next => { setConfig(next); setProblems([]); setSaveError(''); setSaveState('') }

  const findModels = async (cfg = config) => {
    if (!cfg || cfg.adapter === 'claude-local') return
    setDiscovering(true)
    const forKey = `${cfg.adapter}|${(cfg.endpoint || '').replace(/\/$/, '')}`
    try { setDiscovery({ forKey, ...(await discoverLlmModels(cfg.adapter, cfg.endpoint)) }) }
    catch (error) { setDiscovery({ forKey, status: 'error', models: [], message: error.message }) }
    finally { setDiscovering(false) }
  }

  const test = async () => {
    const found = routeProblems(config); setProblems(found)
    if (found.length) return
    setTesting(true); setTestResult(null)
    try { setTestResult(await testLlmSettings(config)) }
    catch (error) { setTestResult({ ok: false, error: error.message, tested: { adapter: config.adapter, endpoint: config.endpoint ?? null, model: config.model } }) }
    finally { setTesting(false) }
  }

  const save = async () => {
    const found = routeProblems(config); setProblems(found)
    if (found.length) return
    setSaving(true); setSaveError('')
    try {
      await saveLlmSettings(config)
      setSavedKey(routeKey(config) + JSON.stringify(config.preset)); setSaveState('saved')
    } catch (error) { setSaveError(error.message) }
    finally { setSaving(false) }
  }

  const modelOptions = shownDiscovery?.status === 'ok' ? shownDiscovery.models : []
  const modelInList = modelOptions.some(m => m.name === config?.model)

  return (
    <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 lg:py-8 flex flex-col gap-5 local-ai-page">
      <section className="app-panel p-5 sm:p-6">
        <p className="eyebrow">Local AI</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight" style={{ color: 'var(--text)' }}>Summaries and meeting notes</h1>
        <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
          Choose the model that writes summaries, decisions and action items from transcripts. It only ever sees transcript text, never audio.
        </p>
      </section>

      {!config && !loadError && <Loading label="Loading AI settings…" />}
      {loadError && <ErrorState error={loadError} what="AI settings" onRetry={load} />}

      {config && (
        <>
          <section className="app-panel p-4 sm:p-5 grid gap-3" aria-labelledby="route-heading">
            <h2 id="route-heading" className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Where the model runs</h2>
            {providersError && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>Couldn't load the provider list: {providersError}</p>}
            {!providers && !providersError && <Loading label="Loading providers…" />}
            <div role="radiogroup" aria-labelledby="route-heading" className="grid gap-2">
              {local.map(p => {
                const Icon = p.connection === 'cli' ? Terminal : Server
                const checked = config.adapter === p.adapter
                return (
                  <label key={p.id} className="provider-option" data-checked={checked}>
                    <input type="radio" name="llm-route" value={p.adapter} checked={checked}
                      onChange={() => { const next = switchAdapter(config, p.adapter); editRoute(next); setDiscovery(null) }} />
                    <Icon size={17} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <strong>{p.name}</strong>
                      {p.note && <small>{p.note}</small>}
                      <small>{p.privacy} {p.cost}</small>
                    </span>
                  </label>
                )
              })}
            </div>

            {needsEndpoint && (
              <div className="grid gap-1">
                <label htmlFor="llm-endpoint" className="text-sm font-medium">Server address</label>
                <div className="flex gap-2 flex-wrap">
                  <input id="llm-endpoint" className="field-input px-3 flex-1 min-w-[14rem]" inputMode="url" value={config.endpoint || ''}
                    onChange={e => editRoute({ ...config, endpoint: e.target.value })} placeholder="http://127.0.0.1:11434"
                    aria-describedby="llm-endpoint-hint" />
                  <button type="button" className="secondary-button" onClick={() => findModels()} disabled={discovering || !config.endpoint} aria-busy={discovering}>
                    {discovering ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Search size={15} aria-hidden="true" />} Find models
                  </button>
                </div>
                <p id="llm-endpoint-hint" className="text-xs" style={{ color: 'var(--muted)' }}>Must be this computer, your private network, or a service name in your compose file.</p>
              </div>
            )}

            {needsEndpoint && (
              <div className="grid gap-1">
                {shownDiscovery && (
                  <p role="status" className={`text-sm ${shownDiscovery.status === 'ok' ? '' : 'state-card tone-warning'}`} data-discovery={shownDiscovery.status}>
                    {shownDiscovery.message}
                  </p>
                )}
                <label htmlFor="llm-model" className="text-sm font-medium">Model</label>
                {modelOptions.length > 0 ? (
                  <>
                    <select id="llm-model" className="field-input px-3" value={modelInList ? config.model : MANUAL}
                      onChange={e => editRoute({ ...config, model: e.target.value === MANUAL ? '' : e.target.value })}>
                      {modelOptions.map(m => (
                        <option key={m.name} value={m.name}>{[m.name, m.parameterSize, formatBytes(m.sizeBytes)].filter(Boolean).join(' · ')}</option>
                      ))}
                      <option value={MANUAL}>Type a different name…</option>
                    </select>
                    {!modelInList && (
                      <input aria-label="Model name" className="field-input px-3" value={config.model || ''} placeholder="model name"
                        onChange={e => editRoute({ ...config, model: e.target.value })} />
                    )}
                  </>
                ) : (
                  <input id="llm-model" className="field-input px-3" value={config.model || ''} placeholder={config.adapter === 'ollama' ? 'e.g. qwen2.5:3b' : 'model name'}
                    onChange={e => editRoute({ ...config, model: e.target.value })} aria-describedby="llm-model-hint" />
                )}
                {!shownDiscovery && <p id="llm-model-hint" className="text-xs" style={{ color: 'var(--muted)' }}>Use Find models to list what is installed, or type a name.</p>}
              </div>
            )}

            {config.adapter === 'claude-local' && (
              <p className="text-sm" style={{ color: 'var(--muted)' }}>Claude Code chooses its own model. Test checks that the <code>claude</code> command is installed and signed in on the server.</p>
            )}

            {problems.length > 0 && <ul role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{problems.map(p => <li key={p}>{p}</li>)}</ul>}

            <div className="flex gap-2 flex-wrap items-center">
              <button type="button" className="secondary-button" onClick={test} disabled={testing} aria-busy={testing}>
                {testing ? <LoaderCircle className="animate-spin" size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />} Test this route
              </button>
              <button type="button" className="primary-button" onClick={save} disabled={saving || !dirty} aria-busy={saving}>
                {saveState === 'saved' && !dirty ? <Check size={15} aria-hidden="true" /> : <Save size={15} aria-hidden="true" />} {saveState === 'saved' && !dirty ? 'Saved' : 'Save'}
              </button>
              {dirty && <span className="text-xs" style={{ color: 'var(--muted)' }}>Unsaved changes</span>}
            </div>
            {saveError && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>Couldn't save: {saveError}</p>}

            <div aria-live="polite" data-testid="llm-test-result">
              {shownResult && (
                <div className={`state-card ${shownResult.ok ? '' : 'tone-error'}`}>
                  {shownResult.ok ? <Check size={16} aria-hidden="true" /> : <CircleAlert size={16} aria-hidden="true" />}
                  <div className="state-copy text-sm">
                    <strong>{shownResult.ok ? 'This route answered' : 'This route did not answer'}</strong>
                    <p>Tested {selected?.name || config.adapter}{config.adapter !== 'claude-local' ? ` · ${config.model} at ${config.endpoint}` : ''}
                      {shownResult.runtime?.runtimeMs ? ` · ${(shownResult.runtime.runtimeMs / 1000).toFixed(2)} s` : ''}</p>
                    {!shownResult.ok && <p>{shownResult.error}</p>}
                  </div>
                </div>
              )}
              {testResult && !shownResult && <p className="text-xs" style={{ color: 'var(--muted)' }}>The last test was for a different route. Test again to check this one.</p>}
            </div>
          </section>

          <section className="app-panel p-4 sm:p-5 grid gap-2" aria-labelledby="preset-heading">
            <h2 id="preset-heading" className="text-lg font-semibold" style={{ color: 'var(--text)' }}>What meeting notes include</h2>
            <fieldset className="scope-picker">
              <legend className="sr-only">Meeting note sections</legend>
              {Object.entries(PRESET_LABELS).map(([k, label]) => (
                <label key={k}><input type="checkbox" checked={Boolean(config.preset[k])}
                  onChange={e => { setConfig(c => ({ ...c, preset: { ...c.preset, [k]: e.target.checked } })); setSaveState('') }} /><span>{label}</span></label>
              ))}
            </fieldset>
          </section>

          {hosted.length > 0 && (
            <section className="app-panel p-4 sm:p-5 grid gap-2" aria-labelledby="hosted-heading">
              <h2 id="hosted-heading" className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Hosted AI services</h2>
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                These would send transcript text to another company and charge per use. This server can't connect to them, and there is no key field, so a key can't be entered and silently ignored.
              </p>
              <ul className="grid gap-2" role="list">
                {hosted.map(p => (
                  <li key={p.id} className="provider-option is-unavailable">
                    <Cloud size={17} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <strong>{p.name}</strong> <em className="text-xs">Not available</em>
                      <small>Connects with an API key. {p.privacy} {p.cost}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  )
}
