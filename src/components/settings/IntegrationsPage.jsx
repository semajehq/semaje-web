import { useEffect, useRef, useState } from 'react'
import { Check, Cloud, FolderSync, Mail, MessageSquare, Plus, RefreshCcw, ShieldCheck, Trash2, Webhook, X } from 'lucide-react'
import { createWebhook, deleteWebhook, getIntegrations } from '../../utils/apiClient'
import { ErrorState, Loading } from '../ui/States'

// Built-in destinations are configured by the server operator (environment variables), not in the
// browser, so credentials never pass through this page. The page says which setting turns each on.
const DESTINATIONS = [
  { key: 'local', label: 'Folder on the server', setting: 'INTEGRATION_FILE_SYNC_DIR', icon: FolderSync, what: 'Writes transcripts to a folder on the server.' },
  { key: 'nextcloud', label: 'Nextcloud', setting: 'NEXTCLOUD_WEBDAV_URL, NEXTCLOUD_USERNAME, NEXTCLOUD_PASSWORD', icon: Cloud, what: 'Uploads transcripts to a Nextcloud folder.' },
  { key: 'slack', label: 'Slack', setting: 'SLACK_WEBHOOK_URL', icon: MessageSquare, what: 'Posts a summary to a Slack channel.' },
  { key: 'teams', label: 'Microsoft Teams', setting: 'TEAMS_WEBHOOK_URL', icon: MessageSquare, what: 'Posts a summary to a Teams channel.' },
  { key: 'email', label: 'Email', setting: 'SMTP_URL', icon: Mail, what: 'Emails transcripts through your mail server.' },
]

export const EVENT_LABELS = {
  'job.succeeded': 'Transcription finished',
  'job.failed': 'Transcription failed',
  'transcript.updated': 'Transcript edited',
  'action.created': 'Action item added',
}

const hostOf = url => { try { return new URL(url).host } catch { return url } }

export default function IntegrationsPage() {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState(['job.succeeded'])
  const [fieldErrors, setFieldErrors] = useState({})
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(null)
  const [removeError, setRemoveError] = useState('')
  const nameRef = useRef(null), urlRef = useRef(null)

  const load = async () => {
    try { setData(await getIntegrations()); setLoadError(null) }
    catch (error) { setLoadError(error) }
  }
  useEffect(() => { load() }, [])

  const strictLocal = Boolean(data?.strictLocal)
  const canAddWebhooks = Boolean(data) && !strictLocal && Boolean(data.webhookSigning)
  const toggleEvent = event => setEvents(current => current.includes(event) ? current.filter(item => item !== event) : [...current, event])

  const addWebhook = async event => {
    event.preventDefault()
    if (saving || !canAddWebhooks) return
    const errors = {}
    if (!name.trim()) errors.name = 'Give the webhook a name, such as the tool it sends to.'
    let parsed = null
    try { parsed = new URL(url.trim()) } catch { /* invalid */ }
    if (!url.trim()) errors.url = 'Enter the address that should receive events.'
    else if (!parsed || !/^https?:$/.test(parsed.protocol)) errors.url = 'Enter a full web address starting with https:// (or http:// on your own network).'
    if (!events.length) errors.events = 'Choose at least one event.'
    setFieldErrors(errors)
    if (errors.name) { nameRef.current?.focus(); return }
    if (errors.url) { urlRef.current?.focus(); return }
    if (errors.events) return
    setSaving(true); setSaveError('')
    try {
      await createWebhook({ name: name.trim(), url: url.trim(), events })
      setName(''); setUrl(''); setEvents(['job.succeeded']); await load()
    } catch (error) { setSaveError(error.message || 'The webhook was not added.') }
    finally { setSaving(false) }
  }

  const removeWebhook = async id => {
    setRemoveError('')
    try { await deleteWebhook(id); setConfirming(null); await load() }
    catch (error) { setRemoveError(error.message || 'The webhook was not removed.') }
  }

  const blockedReason = !data ? '' : strictLocal
    ? 'Local-only mode is on, so this server sends nothing to other services. An operator can turn it off with STRICT_LOCAL_MODE=false.'
    : !data.webhookSigning
      ? 'Webhooks are off until the server has a signing secret. An operator sets WEBHOOK_SECRET (32+ random characters) and restarts the API; receivers use it to check that events really came from this server.'
      : ''

  return (
    <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 lg:py-8 flex flex-col gap-5 integrations-simple">
      <section className="app-panel p-5 sm:p-6">
        <p className="eyebrow">Integrations</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight" style={{ color: 'var(--text)' }}>Send transcripts to other tools</h1>
        <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
          <ShieldCheck size={14} aria-hidden="true" className="inline mr-1" />
          Nothing leaves this server until it is set up here or by your server operator.
        </p>
      </section>

      {!data && !loadError && <Loading label="Loading integrations…" />}
      {loadError && <ErrorState error={loadError} what="Integrations" onRetry={load} />}

      {data && (
        <>
          <section className="app-panel p-4 sm:p-5 grid gap-3" aria-labelledby="destinations-heading">
            <div>
              <h2 id="destinations-heading" className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Built-in destinations</h2>
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                Set up on the server, so passwords and tokens never pass through the browser. Once one is connected, a Send control appears on each transcript.
              </p>
            </div>
            <ul className="grid gap-2" role="list">
              {DESTINATIONS.map(({ key, label, setting, icon: Icon, what }) => {
                const connected = Boolean(data.adapters?.[key])
                const state = connected ? 'Connected' : strictLocal && key !== 'local' ? 'Off (local-only mode)' : 'Not set up'
                return (
                  <li key={key} className="destination-row" data-connected={connected}>
                    <Icon size={18} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <strong>{label}</strong>
                      <p>{what}</p>
                      {!connected && <p className="destination-setting">Server setting: <code>{setting}</code></p>}
                    </div>
                    <span className="destination-state">{connected ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}{state}</span>
                  </li>
                )
              })}
            </ul>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              Share links: {data.sharing?.enabled ? (data.sharing.localOnly ? 'on, for this network only' : 'on') : 'off'}.
            </p>
          </section>

          <section className="app-panel p-4 sm:p-5 grid gap-3" aria-labelledby="webhooks-heading">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="webhooks-heading" className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Webhooks</h2>
                <p className="text-sm" style={{ color: 'var(--muted)' }}>Tell another app when something happens, such as a transcription finishing.</p>
              </div>
              <button type="button" className="icon-button h-9 w-9 rounded-lg" onClick={load} aria-label="Refresh integrations" title="Refresh"><RefreshCcw size={14} aria-hidden="true" /></button>
            </div>

            {blockedReason && <p className="state-card tone-warning text-sm" role="status">{blockedReason}</p>}

            <form className="grid gap-3" onSubmit={addWebhook} noValidate aria-describedby={blockedReason ? undefined : undefined}>
              <fieldset disabled={!canAddWebhooks || saving} className="grid gap-3">
                <div className="grid gap-1">
                  <label htmlFor="webhook-name" className="text-sm font-medium">Name <span aria-hidden="true">*</span><span className="sr-only"> (required)</span></label>
                  <input id="webhook-name" ref={nameRef} className="field-input px-3" value={name} onChange={e => setName(e.target.value)}
                    placeholder="e.g. n8n automation" maxLength={120} aria-required="true" aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'webhook-name-error' : undefined} />
                  {fieldErrors.name && <p id="webhook-name-error" role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{fieldErrors.name}</p>}
                </div>
                <div className="grid gap-1">
                  <label htmlFor="webhook-url" className="text-sm font-medium">Address <span aria-hidden="true">*</span><span className="sr-only"> (required)</span></label>
                  <input id="webhook-url" ref={urlRef} type="url" inputMode="url" className="field-input px-3" value={url} onChange={e => setUrl(e.target.value)}
                    placeholder="https://automation.example/hooks/semaje" aria-required="true" aria-invalid={Boolean(fieldErrors.url)}
                    aria-describedby={fieldErrors.url ? 'webhook-url-error' : 'webhook-url-hint'} />
                  {fieldErrors.url
                    ? <p id="webhook-url-error" role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{fieldErrors.url}</p>
                    : <p id="webhook-url-hint" className="text-xs" style={{ color: 'var(--muted)' }}>Each event is sent as JSON with an X-Semaje-Signature header.</p>}
                </div>
                <fieldset className="scope-picker">
                  <legend>Send when</legend>
                  {Object.entries(EVENT_LABELS).map(([event, label]) => (
                    <label key={event}><input type="checkbox" checked={events.includes(event)} onChange={() => toggleEvent(event)} /><span>{label}</span></label>
                  ))}
                </fieldset>
                {fieldErrors.events && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{fieldErrors.events}</p>}
                <div><button type="submit" className="primary-button" aria-busy={saving}><Plus size={15} aria-hidden="true" /> {saving ? 'Adding…' : 'Add webhook'}</button></div>
              </fieldset>
              {saveError && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>Couldn't add the webhook: {saveError}</p>}
            </form>

            {removeError && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>Couldn't remove the webhook: {removeError}</p>}
            <ul className="grid gap-2" role="list" aria-label="Your webhooks">
              {(data.webhooks || []).map(item => (
                <li key={item.id} className="destination-row">
                  <Webhook size={16} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <strong>{item.name}</strong>
                    <p>{hostOf(item.url)}</p>
                    <p>{(item.events || []).map(e => EVENT_LABELS[e] || e).join(', ')}</p>
                  </div>
                  {confirming === item.id ? (
                    <span className="flex gap-2 items-center flex-wrap">
                      <span className="text-xs">Stop sending events here?</span>
                      <button type="button" className="danger-button" onClick={() => removeWebhook(item.id)}>Remove</button>
                      <button type="button" className="secondary-button" onClick={() => setConfirming(null)}>Cancel</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirming(item.id)} aria-label={`Remove webhook ${item.name}`} title="Remove"><Trash2 size={14} aria-hidden="true" /></button>
                  )}
                </li>
              ))}
              {!data.webhooks?.length && <li className="text-sm" style={{ color: 'var(--muted)' }}>No webhooks yet.</li>}
            </ul>
          </section>

          <section className="app-panel p-4 sm:p-5 grid gap-2" aria-labelledby="deliveries-heading">
            <h2 id="deliveries-heading" className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Recent deliveries</h2>
            <ul className="grid gap-2" role="list">
              {(data.deliveries || []).map(item => (
                <li key={item.id} className="destination-row" data-status={item.status}>
                  <span aria-hidden="true">{item.status === 'succeeded' ? <Check size={13} /> : <X size={13} />}</span>
                  <div className="min-w-0 flex-1">
                    <strong>{item.status === 'succeeded' ? 'Delivered' : 'Failed'}: {EVENT_LABELS[item.event] || item.event}</strong>
                    <p>{item.adapter}{item.destination ? ` to ${item.destination}` : ''}</p>
                    {item.error && <p>{item.error}</p>}
                  </div>
                  <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</time>
                </li>
              ))}
              {!data.deliveries?.length && <li className="text-sm" style={{ color: 'var(--muted)' }}>Nothing has been sent yet.</li>}
            </ul>
          </section>
        </>
      )}
    </main>
  )
}
